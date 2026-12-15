#!/usr/bin/env python3
"""
为「哈基米 (Hakimi)」生成量身定制的 Live2D 数据驱动九轴头部变形网格 (head9Axis)。

核心几何模型：内部颅心自转球面（Pivot-Centered 3D Skull Rotation）
- 旋转轴穿过颈椎上端与颅腔内部 (Z_PIVOT)，保证大角度转头与俯仰时脑袋稳稳立在脖子上绝不脱颈；
- 鼻/眼/嘴/前刘海位于旋转轴前方 (+z_rel) -> 大幅正向球面视差；
- 脸底采用非对称 3/4 侧颜轮廓重塑（远侧颧颊内收、近侧拉直、下巴锁颈不脱节）；
- 双耳/后脑勺位于旋转轴后方 (-z_rel) -> 明显反向深度位移，立体感饱满不纸片；
- 所有附属部件（发卡、呆毛、猫耳根、耳环）直接锁死到已拟合母网格的精确落点，拼缝误差 -> 0.000px。
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Callable, Dict, List, Tuple

import numpy as np

RIG_PATH = Path(r"d:\MyProject\Misakagolangcore-live2d-studio\langcore-live2d-studio\public\model_gemini\rig.json")

# ---------------------------------------------------------------------------
# 1. 哈基米面部与颅球实测几何常量（864x1152 画布像素坐标系）
# ---------------------------------------------------------------------------
CX = 431.7         # 面部与颅球中轴 X
CY = 192.0         # 颅球旋转中心 Y（眼眶与眉心之间）
CHIN_Y = 262.0     # 下巴底端 Y
FACE_HALF_W = 62.6

# 内部颅心自转球面参数（AngleX/Y = ±30° 时的目标 3D 球面角）
YAW_MAX = 0.64     # ~36.7° 等效 3D 水平转角
PITCH_MAX = 0.44   # ~25.2° 等效 3D 俯仰角
SPHERE_RZ = 68.0   # 椭球前凸半径 (px)
Z_PIVOT = 46.0     # 内部旋转轴深度：大于 Z_PIVOT 为前景正向视差，小于 Z_PIVOT 为后景反向视差
PERSP_K = 0.0018   # 弱透视近大远小系数（远侧眼自然收窄 ~22%，近侧眼微展）

POSES: List[Tuple[str, float, float]] = [
    ("left", -1.0, 0.0),
    ("right", 1.0, 0.0),
    ("up", 0.0, 1.0),
    ("down", 0.0, -1.0),
    ("upLeft", -1.0, 1.0),
    ("upRight", 1.0, 1.0),
    ("downLeft", -1.0, -1.0),
    ("downRight", 1.0, -1.0),
]


def clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else hi if v > hi else v


def smoothstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-9:
        return 1.0 if x >= e1 else 0.0
    t = clamp((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# 2. 4x4 三次贝塞尔最小二乘拟合
# ---------------------------------------------------------------------------
def _bernstein3_vec(t: np.ndarray) -> np.ndarray:
    s = 1.0 - t
    return np.stack([s**3, 3.0 * s**2 * t, 3.0 * s * t**2, t**3], axis=-1)


_SAMPLE_UV = np.linspace(0.0, 1.0, 9)
_BU = _bernstein3_vec(_SAMPLE_UV)
_BV = _bernstein3_vec(_SAMPLE_UV)

_A_MAT = np.zeros((81, 16), dtype=np.float64)
for _vj in range(9):
    for _ui in range(9):
        _row = _vj * 9 + _ui
        for _j in range(4):
            for _i in range(4):
                _A_MAT[_row, _j * 4 + _i] = _BV[_vj, _j] * _BU[_ui, _i]

_PINV_A = np.linalg.pinv(_A_MAT)


def fit_bezier_grid(
    bounds: Dict[str, float],
    field_fn: Callable[[float, float], Tuple[float, float]],
) -> Dict[str, List[float]]:
    bx, by, bw, bh = bounds["x"], bounds["y"], bounds["w"], bounds["h"]
    vals_x = np.empty(81, dtype=np.float64)
    vals_y = np.empty(81, dtype=np.float64)
    idx = 0
    for v in _SAMPLE_UV:
        y = by + v * bh
        for u in _SAMPLE_UV:
            x = bx + u * bw
            dx, dy = field_fn(x, y)
            vals_x[idx] = dx
            vals_y[idx] = dy
            idx += 1
    ctrl_x = _PINV_A @ vals_x
    ctrl_y = _PINV_A @ vals_y
    return {
        "dx": [round(float(v), 2) for v in ctrl_x],
        "dy": [round(float(v), 2) for v in ctrl_y],
    }


def eval_bezier_grid(grid: Dict[str, List[float]], u: float, v: float) -> Tuple[float, float]:
    bu = _bernstein3_vec(np.array([clamp(u, 0.0, 1.0)]))[0]
    bv = _bernstein3_vec(np.array([clamp(v, 0.0, 1.0)]))[0]
    dx = 0.0
    dy = 0.0
    for j in range(4):
        for i in range(4):
            w = float(bv[j] * bu[i])
            dx += w * grid["dx"][j * 4 + i]
            dy += w * grid["dy"][j * 4 + i]
    return dx, dy


def eval_part_grid_at_xy(
    grid_set: Dict[str, Dict[str, List[float]]],
    bounds: Dict[str, float],
    pose_key: str,
    px: float,
    py: float,
) -> Tuple[float, float]:
    u = clamp((px - bounds["x"]) / max(1e-4, bounds["w"]), 0.0, 1.0)
    v = clamp((py - bounds["y"]) / max(1e-4, bounds["h"]), 0.0, 1.0)
    return eval_bezier_grid(grid_set[pose_key], u, v)


# ---------------------------------------------------------------------------
# 3. 内部颅心自转 3D 投影核心
# ---------------------------------------------------------------------------
def sphere_project(
    x: float,
    y: float,
    z_layer: float,
    ax: float,
    ay: float,
    *,
    yaw_scale: float = 1.0,
    pitch_scale: float = 1.0,
    squeeze_weight: float = 0.72,
    persp_weight: float = 1.0,
) -> Tuple[float, float]:
    """
    以颅腔内部 (CX, CY, Z_PIVOT) 为旋转中心的真 3D 球面投影。
    - z_rel = z_surface - Z_PIVOT：前景(>0)正向大位移，后景(<0)反向大位移，颈心(~0)稳立不脱节。
    """
    yaw = ax * YAW_MAX * yaw_scale
    pitch = ay * PITCH_MAX * pitch_scale

    dx0 = x - CX
    dy0 = y - CY

    rn2 = (dx0 / 78.0) ** 2 + (dy0 / 98.0) ** 2
    z_surface = SPHERE_RZ * math.sqrt(max(0.04, 1.0 - 0.66 * min(1.34, rn2))) + z_layer
    z_rel = z_surface - Z_PIVOT

    cy = math.cos(yaw)
    sy = math.sin(yaw)
    cp = math.cos(pitch)
    sp = math.sin(pitch)

    cos_eff = 1.0 - (1.0 - cy) * squeeze_weight
    x1 = dx0 * cos_eff + z_rel * sy
    z1 = -dx0 * sy + z_rel * cy

    cos_p_eff = 1.0 - (1.0 - cp) * 0.68
    y2 = dy0 * cos_p_eff - z1 * sp
    z2 = dy0 * sp + z1 * cp

    # 弱透视近大远小（近侧略饱满、远侧明显收窄）
    p_scale = clamp(1.0 + PERSP_K * persp_weight * (z2 - z_rel), 0.78, 1.15)

    # 斜角球面眼线倾斜弧（UL/UR/DL/DR 立体透视倾角）
    diag_tilt = -ax * ay * (dx0 / 68.0) * (5.6 if ay > 0 else 4.5)

    out_dx = x1 * p_scale - dx0
    out_dy = y2 * p_scale - dy0 + diag_tilt
    return out_dx, out_dy


def bangs_crown_field(x: float, y: float, ax: float, ay: float) -> Tuple[float, float]:
    """前发颅冠统一连续场（5 瓣刘海共享）。"""
    side_norm = clamp(abs(x - CX) / 92.0, 0.0, 1.25)
    # 额前凸出 (+18px)，向两侧太阳穴平缓回落（保持远侧发冠稳贴太阳穴，不倒卷盖眼）
    z_layer = 18.0 - 11.5 * (side_norm ** 1.7)
    crown_t = smoothstep(135.0, 86.0, y)
    z_layer -= 4.5 * crown_t

    dx, dy = sphere_project(
        x, y, z_layer, ax, ay,
        yaw_scale=0.95,
        pitch_scale=0.95,
        squeeze_weight=0.42,
        persp_weight=0.55,
    )

    # 低头时头顶圆冠显著前压下沉展示饱满头顶；抬头时刘海轻盈上扬
    if ay < 0:
        dy += (-ay) * (8.0 * crown_t + 3.2)
    elif ay > 0:
        dy -= ay * (2.5 + 2.8 * crown_t)

    # 远侧包脸短鬓角下段轻贴侧脸轮廓，不侵入眼眶
    far_side = smoothstep(0.45, 1.15, ((x - CX) * ax) / 76.0)
    cheek_band = smoothstep(168.0, 240.0, y)
    dx -= ax * far_side * (1.2 + 3.6 * cheek_band)

    return dx, dy


def face_features_field(x: float, y: float, ax: float, ay: float, extra_z: float = 0.0) -> Tuple[float, float]:
    """五官统一球面场（所有 27 个五官层共享，确保眼部各层与牙齿嘴腔 0.00px 严丝合缝）。"""
    side_norm = clamp(abs(x - CX) / 72.0, 0.0, 1.2)
    # 眉眼位于旋转轴前方 (+11.5px)，黄金动漫透视比（远侧眼 ~0.74、近侧眼 ~1.05）
    z_layer = 11.5 - 2.6 * (side_norm ** 2) + extra_z
    dx, dy = sphere_project(
        x, y, z_layer, ax, ay,
        yaw_scale=0.92,
        pitch_scale=0.96,
        squeeze_weight=0.48,
        persp_weight=0.45,
    )

    # 抬头/低头额外强化仰俯视深度感，同时防止斜角远侧眼冲出眶外
    if ay > 0:
        lower_face = smoothstep(192.0, 244.0, y)
        dy -= ay * (4.5 + 2.0 * lower_face)
        far = smoothstep(0.0, 0.9, ((x - CX) * ax) / 52.0)
        dy += abs(ax) * ay * far * 2.0
    elif ay < 0:
        dy += (-ay) * 4.2

    return dx, dy


def face_base_field(x: float, y: float, ax: float, ay: float) -> Tuple[float, float]:
    """
    脸底专属非对称 3/4 侧颜重塑场：
    - 脸中心稳立在颈柱上方 (dx ≈ +11px)，眼眶/颧骨远侧外缘稳稳包住远侧眼外角（安全留白 >= 8px）；
    - 远侧颧骨以下柔顺内收出 3/4 立体侧颜弧，近侧脸颊拉直成干脆下颌斜线；
    - 下巴底与脖子顶严密锁定不脱颈；
    - 额头上沿平滑融向前发冠场不露肉边。
    """
    side_norm = clamp(abs(x - CX) / FACE_HALF_W, 0.0, 1.2)
    z_layer = 1.5 - 3.5 * (side_norm ** 1.7)
    dx, dy = sphere_project(
        x, y, z_layer, ax, ay,
        yaw_scale=0.88,
        pitch_scale=0.88,
        squeeze_weight=0.38,
        persp_weight=0.42,
    )

    u_signed = (x - CX) / FACE_HALF_W
    turn_dir = 1.0 if ax > 0 else (-1.0 if ax < 0 else 0.0)
    abs_ax = abs(ax)
    if abs_ax > 1e-4:
        far_w = smoothstep(0.32, 1.0, u_signed * turn_dir)
        # 远侧眼眶/颧骨高度(y≈185..215)外撑包住远侧眼，防止远侧眼角戳出脸廓！
        eye_orbit_y = smoothstep(168.0, 195.0, y) * (1.0 - smoothstep(214.0, 232.0, y))
        dx += turn_dir * abs_ax * far_w * (7.5 * eye_orbit_y)

        # 远侧颧骨下方(y≈222..256)柔顺内收，勾勒动漫 3/4 立体脸颊线
        lower_cheek_y = smoothstep(216.0, 236.0, y) * (1.0 - smoothstep(248.0, 262.0, y))
        dx -= turn_dir * abs_ax * far_w * (4.2 * lower_cheek_y)

        # 近侧：侧颊线条适度内拉直成干脆下颌斜线，避免近侧显得臃肿
        near_w = smoothstep(0.42, 1.0, -u_signed * turn_dir)
        cheek_y = smoothstep(180.0, 224.0, y) * (1.0 - smoothstep(240.0, 262.0, y))
        jaw_y = smoothstep(218.0, 260.0, y)
        dx += turn_dir * abs_ax * near_w * (8.5 * cheek_y + 5.8 * jaw_y)

        # 下巴尖柔和偏向转向侧，紧扣颈柱
        chin_tip = smoothstep(228.0, 262.0, y) * (1.0 - smoothstep(0.15, 0.78, abs(u_signed)))
        dx += turn_dir * abs_ax * chin_tip * 5.2

    # 抬头/低头下巴与下颌底塑造（防脱颈）
    chin_band = smoothstep(215.0, 262.0, y)
    if ay > 0:
        # 抬头：下巴底端锚稳，下颌由 V 略圆润变 U（仰视下巴底视角）
        dy = dy * (1.0 - 0.55 * chin_band) - ay * 4.2 * chin_band
        dx += u_signed * ay * 4.2 * chin_band
    elif ay < 0:
        # 低头：下巴略微收尖下压至颈窝
        dy = dy * (1.0 - 0.45 * chin_band) + (-ay) * 5.2 * chin_band
        dx -= u_signed * (-ay) * 4.0 * chin_band

    # 额头上沿平滑融向前发冠，确保永不从刘海顶边缘露肉色
    forehead_blend = smoothstep(155.0, 110.0, y)
    if forehead_blend > 0.0:
        bdx, bdy = bangs_crown_field(x, y, ax, ay)
        dx = dx * (1.0 - forehead_blend) + bdx * forehead_blend
        dy = dy * (1.0 - forehead_blend) + bdy * forehead_blend

    return dx, dy


def ear_field(x: float, y: float, side_sign: int, ax: float, ay: float) -> Tuple[float, float]:
    """双耳位于旋转轴后方 (-16px)：转头时远侧耳自然躲进脸廓后，近侧耳清晰外露。"""
    dx, dy = sphere_project(
        x, y, -16.0, ax, ay,
        yaw_scale=0.88,
        pitch_scale=0.86,
        squeeze_weight=0.52,
        persp_weight=0.50,
    )
    is_far = max(0.0, ax * side_sign)
    is_near = max(0.0, -ax * side_sign)
    ear_root_x = 392.0 if side_sign < 0 else 472.0
    # 远侧耳向头心内收并压窄，近侧耳自然外展
    dx -= side_sign * is_far * 5.0
    dx -= (x - ear_root_x) * is_far * 0.28
    dx += side_sign * is_near * 2.5
    return dx, dy


def back_hair_field(x: float, y: float, side_sign: int, ax: float, ay: float) -> Tuple[float, float]:
    """
    三片后发（back_hair / back_hair_R / back_hair_L）：
    - 顶部发根(y < 150) 严格锁入前发冠，低头绝不冒出猫耳之间；
    - 后脑勺中上段(150..295) 处于旋转轴后方 (-26px)，大角度转头时反向大幅露出厚重秀发体量；
    - 过肩大长发(y > 295) 平滑衰减，丝滑衔接三片独立物理系统。
    """
    crown_lock = smoothstep(158.0, 98.0, y)
    long_falloff = smoothstep(265.0, 620.0, y)

    # 顶部锁冠区
    cdx, cdy = bangs_crown_field(clamp(x, 360.0, 504.0), max(y, 92.0), ax, ay)
    top_dx = cdx * 0.42
    top_dy = cdy * 0.85 + max(0.0, -ay) * 4.5  # 低头时多沉 4.5px 稳稳藏入发冠后

    # 后脑勺反向深度视差（头向右转 -> 后发向画面左移 ~-16px！）
    occ_dx, occ_dy = sphere_project(
        x, min(y, 285.0), -26.0, ax, ay,
        yaw_scale=0.96,
        pitch_scale=0.85,
        squeeze_weight=0.45,
        persp_weight=0.35,
    )
    occ_dx -= ax * 5.0
    if ay > 0:
        occ_dy += ay * 5.5   # 抬头时后脑下沉，仰视纵深感极强
    if side_sign != 0:
        is_far = max(0.0, ax * side_sign)
        is_near = max(0.0, -ax * side_sign)
        occ_dx -= side_sign * is_far * 4.2
        occ_dx += side_sign * is_near * 3.8

    dx = occ_dx * (1.0 - crown_lock) + top_dx * crown_lock
    dy = occ_dy * (1.0 - crown_lock) + top_dy * crown_lock

    # 过肩长发平滑衰减，避免底部发卷硬扯
    dx *= 1.0 - 0.68 * long_falloff
    dy *= 1.0 - 0.78 * long_falloff
    return dx, dy


# ---------------------------------------------------------------------------
# 4. 主流程：先拟合母网格，再把附属部件严格锚定到母网格，实现 0.000px 拼缝！
# ---------------------------------------------------------------------------
def build_grid_set(
    bounds: Dict[str, float],
    pose_field_factory: Callable[[float, float], Callable[[float, float], Tuple[float, float]]],
) -> Dict[str, Dict[str, List[float]]]:
    grid_set: Dict[str, Dict[str, List[float]]] = {}
    for key, ax, ay in POSES:
        fn = pose_field_factory(ax, ay)
        grid_set[key] = fit_bezier_grid(bounds, fn)
    return grid_set


def main() -> None:
    with RIG_PATH.open("r", encoding="utf-8") as f:
        rig = json.load(f)

    parts_by_id = {p["id"]: p for p in rig["parts"]}

    # groups.face 联合包围盒
    face_parts = [p for p in rig["parts"] if p["group"] == "face"]
    f_min_x = min(p["bounds"]["x"] for p in face_parts)
    f_min_y = min(p["bounds"]["y"] for p in face_parts)
    f_max_x = max(p["bounds"]["x"] + p["bounds"]["w"] for p in face_parts)
    f_max_y = max(p["bounds"]["y"] + p["bounds"]["h"] for p in face_parts)
    face_group_bounds = {
        "x": round(f_min_x, 2),
        "y": round(f_min_y, 2),
        "w": round(f_max_x - f_min_x, 2),
        "h": round(f_max_y - f_min_y, 2),
    }

    # 1) groups.face（全部 27 个五官层共场，眼白/虹膜/高光/睫毛/牙齿 0.00px 贴合）
    face_group_grid = build_grid_set(
        face_group_bounds,
        lambda ax, ay: (lambda x, y: face_features_field(x, y, ax, ay, extra_z=0.0)),
    )
    face_group_entry = {
        "bounds": face_group_bounds,
        **face_group_grid,
    }

    part_grids: Dict[str, Dict[str, Dict[str, List[float]]]] = {}

    # 2) 鼻尖 & 嘴唇微凸纵深（叠加在 groups.face 之上，4 个嘴层严格同一差值确保牙齿紧贴）
    def delta_extra_z(extra_z: float):
        return lambda ax, ay: (
            lambda x, y: (
                face_features_field(x, y, ax, ay, extra_z=extra_z)[0]
                - face_features_field(x, y, ax, ay, extra_z=0.0)[0],
                face_features_field(x, y, ax, ay, extra_z=extra_z)[1]
                - face_features_field(x, y, ax, ay, extra_z=0.0)[1],
            )
        )

    part_grids["nose"] = build_grid_set(parts_by_id["nose"]["bounds"], delta_extra_z(7.5))
    for mouth_id in ("mouth_closed", "mouth_cavity_tongue", "mouth_teeth_fangs", "mouth_pout"):
        if mouth_id in parts_by_id:
            part_grids[mouth_id] = build_grid_set(parts_by_id[mouth_id]["bounds"], delta_extra_z(3.2))

    # 3) 脸底（非对称 3/4 侧颜）
    part_grids["face_base"] = build_grid_set(
        parts_by_id["face_base"]["bounds"],
        lambda ax, ay: (lambda x, y: face_base_field(x, y, ax, ay)),
    )

    # 4) 5 瓣独立刘海（先拟合母网格，确保发冠完整连续）
    for pid in (
        "hair_bangs_center",
        "hair_bangs_L",
        "hair_bangs_R",
        "hair_bangs_cheek_L",
        "hair_bangs_cheek_R",
    ):
        part_grids[pid] = build_grid_set(
            parts_by_id[pid]["bounds"],
            lambda ax, ay: (lambda x, y: bangs_crown_field(x, y, ax, ay)),
        )

    # 5) 附属部件精准锚定到已拟合的母网格（杜绝任何逼近残差造成的缝隙！）
    cheek_L_bounds = parts_by_id["hair_bangs_cheek_L"]["bounds"]
    cheek_R_bounds = parts_by_id["hair_bangs_cheek_R"]["bounds"]

    # 5.1 四角星发卡：锚点 (508, 156) 严格取自 hair_bangs_cheek_L 拟合网格 -> 0.000px 误差！
    star_grid: Dict[str, Dict[str, List[float]]] = {}
    for key, ax, ay in POSES:
        ax_pt, ay_pt = 508.0, 156.0
        cdx, cdy = eval_part_grid_at_xy(part_grids["hair_bangs_cheek_L"], cheek_L_bounds, key, ax_pt, ay_pt)
        scale_x = 1.0 - max(0.0, ax) * 0.22 + max(0.0, -ax) * 0.04
        scale_y = 1.0 - abs(ay) * 0.05
        star_grid[key] = fit_bezier_grid(
            parts_by_id["star_hairpin"]["bounds"],
            lambda x, y, cdx_=cdx, cdy_=cdy, sx=scale_x, sy=scale_y: (
                cdx_ + (x - ax_pt) * (sx - 1.0),
                cdy_ + (y - ay_pt) * (sy - 1.0),
            ),
        )
    part_grids["star_hairpin"] = star_grid

    # 5.2 呆毛：发旋根 (432, 95) 严格取自 hair_bangs_cheek_L 拟合网格 -> 0.000px 误差！
    ahoge_grid: Dict[str, Dict[str, List[float]]] = {}
    for key, ax, ay in POSES:
        rdx, rdy = eval_part_grid_at_xy(part_grids["hair_bangs_cheek_L"], cheek_L_bounds, key, 432.0, 95.0)
        ahoge_grid[key] = fit_bezier_grid(
            parts_by_id["ahoge"]["bounds"],
            lambda x, y, rdx_=rdx, rdy_=rdy, ax_=ax, ay_=ay: (
                rdx_ + ax_ * 4.0 * clamp((96.0 - y) / 44.0, 0.0, 1.0),
                rdy_ + (-ay_) * 5.5 * clamp((96.0 - y) / 44.0, 0.0, 1.0),
            ),
        )
    part_grids["ahoge"] = ahoge_grid

    # 5.3 双猫耳：耳根斜底边直接采样对应侧 hair_bangs_cheek 拟合网格并微咬进发冠 2.5px -> 绝对零白缝！
    for pid, sign, cheek_id, cheek_b in (
        ("cat_ear_R", -1, "hair_bangs_cheek_R", cheek_R_bounds),
        ("cat_ear_L", 1, "hair_bangs_cheek_L", cheek_L_bounds),
    ):
        b = parts_by_id[pid]["bounds"]
        ear_grid: Dict[str, Dict[str, List[float]]] = {}
        anchor_x = 384.0 if sign < 0 else 480.0
        for key, ax, ay in POSES:
            is_far = max(0.0, ax * sign)
            is_near = max(0.0, -ax * sign)

            def _cat_fn(
                x: float,
                y: float,
                b_=b,
                s_=sign,
                cid_=cheek_id,
                cb_=cheek_b,
                k_=key,
                ax_=ax,
                ay_=ay,
                far_=is_far,
                near_=is_near,
                ax0_=anchor_x,
            ) -> Tuple[float, float]:
                u = clamp((x - b_["x"]) / max(1.0, b_["w"]), 0.0, 1.0)
                v = clamp((y - b_["y"]) / max(1.0, b_["h"]), 0.0, 1.0)
                u_outer = u if s_ > 0 else (1.0 - u)
                v_root = 0.26 + 0.85 * u_outer
                tip_h = clamp((v_root - v) / 0.88, 0.0, 1.0)
                tip_w = tip_h ** 1.4

                # 耳根精准跟随发冠网格，并微向内下咬紧防白缝
                root_dx, root_dy = eval_part_grid_at_xy(
                    part_grids[cid_],
                    cb_,
                    k_,
                    clamp(x, cb_["x"] + 2.0, cb_["x"] + cb_["w"] - 2.0),
                    clamp(y, cb_["y"] + 2.0, cb_["y"] + cb_["h"] - 2.0),
                )
                bite_x = -s_ * (2.6 * far_ + 1.4 * near_) * (1.0 - 0.65 * tip_w)
                bite_y = (1.8 * abs(ax_) + 2.0 * max(0.0, -ay_)) * (1.0 - 0.55 * tip_w)

                # 耳尖 3D 球面视角（位于发冠偏后一点，体现立体耳廓纵深）
                tip_dx, tip_dy = sphere_project(
                    x, y, -4.0, ax_, ay_,
                    yaw_scale=0.92,
                    pitch_scale=0.95,
                    squeeze_weight=0.72,
                    persp_weight=0.85,
                )
                tip_dx -= (x - ax0_) * far_ * 0.22 * tip_w
                tip_dx += (x - ax0_) * near_ * 0.06 * tip_w
                if ay_ < 0:
                    tip_dy += (-ay_) * (8.0 + 4.0 * tip_w)
                elif ay_ > 0:
                    tip_dy -= ay_ * (2.5 * (1.0 - tip_w))

                return (
                    (root_dx + bite_x) * (1.0 - tip_w) + tip_dx * tip_w,
                    (root_dy + bite_y) * (1.0 - tip_w) + tip_dy * tip_w,
                )

            ear_grid[key] = fit_bezier_grid(b, _cat_fn)
        part_grids[pid] = ear_grid

    # 5.4 双丸子头：内根紧贴同侧发冠拟合网格，远侧收进头后、近侧饱满外露且内缘深嵌
    for pid, sign, cheek_id, cheek_b in (
        ("hair_bun_R", -1, "hair_bangs_cheek_R", cheek_R_bounds),
        ("hair_bun_L", 1, "hair_bangs_cheek_L", cheek_L_bounds),
    ):
        b = parts_by_id[pid]["bounds"]
        bun_grid: Dict[str, Dict[str, List[float]]] = {}
        inner_x = (b["x"] + b["w"] * 0.85) if sign < 0 else (b["x"] + b["w"] * 0.15)
        for key, ax, ay in POSES:
            is_far = max(0.0, ax * sign)
            is_near = max(0.0, -ax * sign)

            def _bun_fn(
                x: float,
                y: float,
                b_=b,
                s_=sign,
                cid_=cheek_id,
                cb_=cheek_b,
                k_=key,
                ax_=ax,
                ay_=ay,
                far_=is_far,
                near_=is_near,
                ix_=inner_x,
            ) -> Tuple[float, float]:
                u = clamp((x - b_["x"]) / max(1.0, b_["w"]), 0.0, 1.0)
                u_outer = u if s_ > 0 else (1.0 - u)
                root_dx, root_dy = eval_part_grid_at_xy(
                    part_grids[cid_],
                    cb_,
                    k_,
                    clamp(ix_, cb_["x"] + 2.0, cb_["x"] + cb_["w"] - 2.0),
                    clamp(y, cb_["y"] + 2.0, cb_["y"] + cb_["h"] - 2.0),
                )
                bun_dx, bun_dy = sphere_project(
                    x, y, -16.0, ax_, ay_,
                    yaw_scale=0.90,
                    pitch_scale=0.88,
                    squeeze_weight=0.70,
                    persp_weight=0.75,
                )
                dx = root_dx * (1.0 - 0.62 * u_outer) + bun_dx * (0.62 * u_outer)
                dy = root_dy * (1.0 - 0.50 * u_outer) + bun_dy * (0.50 * u_outer)
                # 远侧收紧躲进头侧，近侧内缘深咬防空隙
                dx -= s_ * far_ * (4.5 + 8.0 * u_outer)
                dx -= s_ * near_ * (3.5 * (1.0 - u_outer))
                dy += abs(ax_) * 1.2
                return dx, dy

            bun_grid[key] = fit_bezier_grid(b, _bun_fn)
        part_grids[pid] = bun_grid

    # 5.5 双耳 & 双耳环（耳环直接拷贝对应 ear 拟合网格在耳垂点的精确落点 -> 0.000px 误差！）
    for pid, sign in (("ear_R", -1), ("ear_L", 1)):
        part_grids[pid] = build_grid_set(
            parts_by_id[pid]["bounds"],
            lambda ax, ay, s=sign: (lambda x, y: ear_field(x, y, s, ax, ay)),
        )
    for pid, ear_id, sign, lx, ly in (
        ("earring_R", "ear_R", -1, 385.0, 226.0),
        ("earring_L", "ear_L", 1, 479.0, 226.0),
    ):
        ear_b = parts_by_id[ear_id]["bounds"]
        ring_grid: Dict[str, Dict[str, List[float]]] = {}
        for key, _, _ in POSES:
            edx, edy = eval_part_grid_at_xy(part_grids[ear_id], ear_b, key, lx, ly)
            ring_grid[key] = {
                "dx": [round(edx, 2)] * 16,
                "dy": [round(edy, 2)] * 16,
            }
        part_grids[pid] = ring_grid

    # 5.6 左右长垂发侧发（顶部锁冠、向下平滑衰减到自然垂落）
    for pid, sign, cheek_id, cheek_b in (
        ("hair_side_R", -1, "hair_bangs_cheek_R", cheek_R_bounds),
        ("hair_side_L", 1, "hair_bangs_cheek_L", cheek_L_bounds),
    ):
        b = parts_by_id[pid]["bounds"]
        side_grid: Dict[str, Dict[str, List[float]]] = {}
        for key, ax, ay in POSES:
            def _side_fn(
                x: float,
                y: float,
                s_=sign,
                cid_=cheek_id,
                cb_=cheek_b,
                k_=key,
                ax_=ax,
                ay_=ay,
            ) -> Tuple[float, float]:
                bdx, bdy = eval_part_grid_at_xy(
                    part_grids[cid_],
                    cb_,
                    k_,
                    clamp(x, cb_["x"] + 2.0, cb_["x"] + cb_["w"] - 2.0),
                    clamp(y, cb_["y"] + 2.0, cb_["y"] + cb_["h"] - 2.0),
                )
                hang_t = smoothstep(185.0, 385.0, y)
                dx = bdx * (1.0 - 0.58 * hang_t)
                dy = bdy * (1.0 - 0.68 * hang_t)
                dx -= ax_ * max(0.0, ax_ * s_) * 2.5 * (1.0 - 0.5 * hang_t)
                return dx, dy

            side_grid[key] = fit_bezier_grid(b, _side_fn)
        part_grids[pid] = side_grid

    # 5.7 三片后发
    for pid, sign in (("back_hair", 0), ("back_hair_R", -1), ("back_hair_L", 1)):
        part_grids[pid] = build_grid_set(
            parts_by_id[pid]["bounds"],
            lambda ax, ay, s=sign: (lambda x, y: back_hair_field(x, y, s, ax, ay)),
        )

    # 6) 动态层级翻转（大幅背向转头时，远侧耳环退至侧发之后自然半遮挡）
    for p in rig["parts"]:
        pid = p["id"]
        if pid == "earring_R":
            p["zShiftByAngleX"] = {"neg": -4, "pos": 0, "threshold": 15}
        elif pid == "earring_L":
            p["zShiftByAngleX"] = {"neg": 0, "pos": -4, "threshold": 15}
        else:
            p.pop("zShiftByAngleX", None)
            p.pop("angleOpacity", None)

    rig["head9Axis"] = {
        "version": 1,
        "parallaxScale": 0.0,
        "groups": {
            "face": face_group_entry,
        },
        "parts": part_grids,
    }

    with RIG_PATH.open("w", encoding="utf-8") as f:
        json.dump(rig, f, ensure_ascii=False, indent=2)
        f.write("\n")

    # -----------------------------------------------------------------------
    # 5. 输出自检报告
    # -----------------------------------------------------------------------
    print(f"[OK] 已生成内部颅心自转九轴数据并写入 {RIG_PATH}")
    print(f"     groups: {list(rig['head9Axis']['groups'].keys())}, parts: {len(part_grids)} 项")

    def sample_part_at(pid: str, pose: str, px: float, py: float) -> Tuple[float, float]:
        b = parts_by_id[pid]["bounds"]
        dx, dy = 0.0, 0.0
        if pid in part_grids:
            pdx, pdy = eval_part_grid_at_xy(part_grids[pid], b, pose, px, py)
            dx += pdx
            dy += pdy
        if parts_by_id[pid]["group"] == "face":
            gdx, gdy = eval_part_grid_at_xy(face_group_grid, face_group_bounds, pose, px, py)
            dx += gdx
            dy += gdy
        return dx, dy

    print("\n--- 关键部位位移自检（AngleX=+30° 右转 / AngleY=+30° 抬头 / AngleY=-30° 低头）---")
    checks = [
        ("face_base 中心", "face_base", 432.0, 195.0),
        ("face_base 下巴尖", "face_base", 432.0, 260.0),
        ("nose 鼻尖", "nose", 431.3, 221.5),
        ("mouth_closed 嘴心", "mouth_closed", 432.0, 235.5),
        ("eye_R 近侧眼(右转)", "eye_R_sclera", 404.0, 204.0),
        ("eye_L 远侧眼(右转)", "eye_L_sclera", 460.5, 203.5),
        ("hair_bangs_center 顶", "hair_bangs_center", 430.0, 110.0),
        ("cat_ear_L 耳根", "cat_ear_L", 482.0, 128.0),
        ("hair_bangs_cheek_L 同点", "hair_bangs_cheek_L", 482.0, 128.0),
        ("star_hairpin 中心", "star_hairpin", 508.0, 156.0),
        ("hair_bangs_cheek_L 发卡点", "hair_bangs_cheek_L", 508.0, 156.0),
        ("ear_L 耳垂", "ear_L", 479.0, 226.0),
        ("earring_L 挂环", "earring_L", 479.0, 226.0),
        ("back_hair 后脑中上", "back_hair", 432.0, 200.0),
        ("back_hair 顶缘", "back_hair", 432.0, 98.0),
    ]
    for label, pid, px, py in checks:
        r = sample_part_at(pid, "right", px, py)
        u = sample_part_at(pid, "up", px, py)
        d = sample_part_at(pid, "down", px, py)
        print(f"  {label:24s} | R:({r[0]:+6.2f},{r[1]:+6.2f}) | U:({u[0]:+6.2f},{u[1]:+6.2f}) | D:({d[0]:+6.2f},{d[1]:+6.2f})")

    # 顺便计算右转时左右眼宽透视压缩比
    r_left_edge = sample_part_at("eye_R_sclera", "right", 384.6, 203.0)[0]
    r_right_edge = sample_part_at("eye_R_sclera", "right", 415.8, 203.0)[0]
    l_left_edge = sample_part_at("eye_L_sclera", "right", 447.5, 203.0)[0]
    l_right_edge = sample_part_at("eye_L_sclera", "right", 478.9, 203.0)[0]
    near_scale = (31.2 + r_right_edge - r_left_edge) / 31.2
    far_scale = (31.4 + l_right_edge - l_left_edge) / 31.4
    print(f"\n--- 眼部透视压缩比与横向空间顺序（右转 AngleX=+30°）---")
    print(f"  近侧眼 (eye_R) 宽度比 = {near_scale:.3f} | 远侧眼 (eye_L) 宽度比 = {far_scale:.3f}")
    face_l_x = 369.1 + sample_part_at("face_base", "right", 369.1, 203.0)[0]
    face_r_x = 494.3 + sample_part_at("face_base", "right", 494.3, 203.0)[0]
    eye_l_outer_x = 478.9 + l_right_edge
    star_cx = 508.0 + sample_part_at("star_hairpin", "right", 508.0, 156.0)[0]
    print(f"  绝对 X 坐标：脸左沿={face_l_x:.1f} < 远眼外角={eye_l_outer_x:.1f} < 脸右沿={face_r_x:.1f} < 发卡中心={star_cx:.1f}")

    print("\n--- 关键拼缝误差检查（8 方向最大欧氏偏差）---")
    seam_pairs = [
        ("hair_bangs_center <-> hair_bangs_L", "hair_bangs_center", "hair_bangs_L", 442.0, 140.0),
        ("hair_bangs_L <-> hair_bangs_cheek_L", "hair_bangs_L", "hair_bangs_cheek_L", 470.0, 130.0),
        ("star_hairpin <-> hair_bangs_cheek_L", "star_hairpin", "hair_bangs_cheek_L", 508.0, 156.0),
        ("earring_L <-> ear_L", "earring_L", "ear_L", 479.0, 226.0),
        ("earring_R <-> ear_R", "earring_R", "ear_R", 385.0, 226.0),
        ("ahoge 根 <-> hair_bangs_cheek_L", "ahoge", "hair_bangs_cheek_L", 432.0, 95.0),
    ]
    for title, p1, p2, px, py in seam_pairs:
        max_err = 0.0
        for key, _, _ in POSES:
            a = sample_part_at(p1, key, px, py)
            b = sample_part_at(p2, key, px, py)
            err = math.hypot(a[0] - b[0], a[1] - b[1])
            if err > max_err:
                max_err = err
        print(f"  {title:38s}: max_err = {max_err:.3f} px")


if __name__ == "__main__":
    main()
