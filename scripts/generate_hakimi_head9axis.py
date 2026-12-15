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


def bangs_crown_field(
    x: float,
    y: float,
    ax: float,
    ay: float,
    petal_depth_boost: float = 0.0,
) -> Tuple[float, float]:
    """
    前发颅冠统一连续场（中间三瓣温和贴额，两侧包脸鬓发最凸出）：
    - 发旋根部 (y < 110) 全部统一平滑衔接，拼缝极小；
    - 中间三瓣 (hair_bangs_center / L / R) 紧贴额眉 (z_layer ≈ 14~16px)，沉稳不浮空；
    - 两侧包脸鬓发 (hair_bangs_cheek_L / R) 随高度向下在太阳穴与脸颊处显著前凸 (+9.5px)，
      形成蓬松包脸的最强立体视差层次，同时严实遮盖近侧太阳穴。
    """
    dx0 = x - CX
    side_norm = clamp(abs(dx0) / 92.0, 0.0, 1.25)
    # 发旋根部统一，向下至额角/脸颊(y=105..215)释放各瓣分层凸度（两侧鬓发最凸）
    arch_y = smoothstep(96.0, 168.0, y) * (1.0 - 0.25 * smoothstep(225.0, 260.0, y))
    crown_t = smoothstep(132.0, 86.0, y)

    # 基础额面温和贴合，两侧鬓发通过 petal_depth_boost 在脸颊弧面凸出至最前层
    z_layer = 15.0 - 9.5 * (side_norm ** 1.75) + petal_depth_boost * arch_y - 3.5 * crown_t

    dx, dy = sphere_project(
        x, y, z_layer, ax, ay,
        yaw_scale=0.95,
        pitch_scale=0.92,
        squeeze_weight=0.46,
        persp_weight=0.58,
    )

    # 低头时头顶圆冠显著前压下沉展示饱满头顶；抬头时刘海轻盈上扬
    if ay < 0:
        dy += (-ay) * (7.8 * crown_t + 3.0)
    elif ay > 0:
        dy -= ay * (2.4 + 2.6 * crown_t)

    # 近侧太阳穴/耳前外沿稳稳撑住，把额角和耳前严实盖住又不显外扩膨胀
    if abs(ax) > 1e-4:
        turn_dir = 1.0 if ax > 0 else -1.0
        abs_ax = abs(ax)
        near_temple = smoothstep(0.32, 0.95, (-dx0 * turn_dir) / 72.0)
        temple_y = smoothstep(105.0, 155.0, y) * (1.0 - smoothstep(235.0, 265.0, y))
        dx -= turn_dir * abs_ax * near_temple * (5.5 * temple_y + 1.5)

        # 远侧包脸鬓角下段轻贴远侧脸颊轮廓，不侵入眼眶
        far_side = smoothstep(0.45, 1.12, (dx0 * turn_dir) / 76.0)
        cheek_band = smoothstep(172.0, 242.0, y)
        dx -= turn_dir * abs_ax * far_side * (1.2 + 3.2 * cheek_band)

    return dx, dy


def face_features_field(x: float, y: float, ax: float, ay: float, extra_z: float = 0.0) -> Tuple[float, float]:
    """五官统一球面场（所有 27 个五官层共享，确保眼部各层与牙齿嘴腔 0.00px 严丝合缝）。"""
    side_norm = clamp(abs(x - CX) / 72.0, 0.0, 1.2)
    # 眉眼位于旋转轴前方 (+11.5px)，黄金动漫透视比（远侧眼 ~0.74、近侧眼 ~1.05）
    z_layer = 11.5 - 2.6 * (side_norm ** 2) + extra_z
    dx, dy = sphere_project(
        x, y, z_layer, ax, ay,
        yaw_scale=0.90,
        pitch_scale=0.80,   # 收敛上下俯仰幅度，避免抬头时嘴唇过度上飘拉长下巴
        squeeze_weight=0.46,
        persp_weight=0.44,
    )

    # 抬头/低头柔和纵深补偿（严格控制嘴与下巴间距，保持萌系短下巴比例）
    if ay > 0:
        dy -= ay * 1.4
        far = smoothstep(0.0, 0.9, ((x - CX) * ax) / 52.0)
        dy += abs(ax) * ay * far * 1.8
    elif ay < 0:
        dy += (-ay) * 2.8

    return dx, dy


def face_base_field(x: float, y: float, ax: float, ay: float) -> Tuple[float, float]:
    """
    脸底专属非对称 3/4 侧颜重塑场：
    - 脸中心稳立在颈柱上方，眼眶/颧骨远侧外缘稳稳包住远侧眼外角（安全留白 >= 8px）；
    - 远侧颧骨以下柔顺内收出精致 3/4 瓜子脸弧线，近侧下颌收直不显圆鼓；
    - 抬头时下巴同步优雅上抬，避免嘴到下巴之间出现过长空白；
    - 额头上沿平滑融向前发冠场不露肉边。
    """
    side_norm = clamp(abs(x - CX) / FACE_HALF_W, 0.0, 1.2)
    z_layer = 1.5 - 3.5 * (side_norm ** 1.7)
    dx, dy = sphere_project(
        x, y, z_layer, ax, ay,
        yaw_scale=0.88,
        pitch_scale=0.82,
        squeeze_weight=0.38,
        persp_weight=0.42,
    )

    u_signed = (x - CX) / FACE_HALF_W
    turn_dir = 1.0 if ax > 0 else (-1.0 if ax < 0 else 0.0)
    abs_ax = abs(ax)
    if abs_ax > 1e-4:
        far_w = smoothstep(0.32, 1.0, u_signed * turn_dir)
        # 远侧眼眶/颧骨高度(y≈185..215)外撑包住远侧眼，防止远侧眼角戳出脸廓
        eye_orbit_y = smoothstep(168.0, 195.0, y) * (1.0 - smoothstep(214.0, 232.0, y))
        dx += turn_dir * abs_ax * far_w * (7.2 * eye_orbit_y)

        # 远侧颧骨下方(y≈218..258)柔顺内收，勾勒精致日系 3/4 侧颜弧
        lower_cheek_y = smoothstep(214.0, 234.0, y) * (1.0 - smoothstep(248.0, 262.0, y))
        dx -= turn_dir * abs_ax * far_w * (5.2 * lower_cheek_y)

        # 近侧：侧颊与下颌适度收直，消除大角度时近侧下颌圆鼓感
        near_w = smoothstep(0.38, 1.0, -u_signed * turn_dir)
        cheek_y = smoothstep(180.0, 224.0, y) * (1.0 - smoothstep(240.0, 262.0, y))
        jaw_y = smoothstep(215.0, 260.0, y)
        dx += turn_dir * abs_ax * near_w * (9.5 * cheek_y + 7.2 * jaw_y)

        # 下巴尖柔和偏向转向侧，紧扣颈柱
        chin_tip = smoothstep(228.0, 262.0, y) * (1.0 - smoothstep(0.15, 0.78, abs(u_signed)))
        dx += turn_dir * abs_ax * chin_tip * 5.8

    # 抬头/低头下巴与下颌底塑造（核心：抬头时让下巴同步跟抬，防止拉出长下巴！）
    chin_band = smoothstep(212.0, 262.0, y)
    if ay > 0:
        # 抬头：下巴顺势上抬至约 -11px，紧贴嘴唇下方保持短下巴可爱比例
        dy = dy * (1.0 - 0.12 * chin_band) - ay * 5.8 * chin_band
        dx += u_signed * ay * 2.2 * chin_band
    elif ay < 0:
        # 低头：下巴略收尖并轻压向颈窝
        dy = dy * (1.0 - 0.35 * chin_band) + (-ay) * 4.2 * chin_band
        dx -= u_signed * (-ay) * 3.8 * chin_band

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

    # 4) 5 瓣独立刘海：中间三瓣温和贴额，两侧包脸鬓发最凸出（蓬松立体包脸层次）
    bangs_boosts = {
        "hair_bangs_center": 0.0,
        "hair_bangs_L": 1.2,
        "hair_bangs_R": 1.2,
        "hair_bangs_cheek_L": 10.5,
        "hair_bangs_cheek_R": 10.5,
    }
    for pid, boost in bangs_boosts.items():
        part_grids[pid] = build_grid_set(
            parts_by_id[pid]["bounds"],
            lambda ax, ay, b_boost=boost: (lambda x, y: bangs_crown_field(x, y, ax, ay, petal_depth_boost=b_boost)),
        )

    # 5) 附属部件精准锚定到已拟合的母网格（杜绝任何逼近残差造成的缝隙！）
    cheek_L_bounds = parts_by_id["hair_bangs_cheek_L"]["bounds"]
    cheek_R_bounds = parts_by_id["hair_bangs_cheek_R"]["bounds"]

    # 5.1 四角星发卡：锚点 (508, 156) 严格取自 hair_bangs_cheek_L 拟合网格，
    #     并结合该点发丝局部切平面旋转角 + 3D 球面侧面透视压窄，真正随头发一起立体旋转！
    star_grid: Dict[str, Dict[str, List[float]]] = {}
    for key, ax, ay in POSES:
        ax_pt, ay_pt = 508.0, 156.0
        cdx, cdy = eval_part_grid_at_xy(part_grids["hair_bangs_cheek_L"], cheek_L_bounds, key, ax_pt, ay_pt)

        # 用有限差分采样 hair_bangs_cheek_L 在发卡附着点处的局部发丝倾角（切向旋转）
        eps = 6.0
        ux1, uy1 = eval_part_grid_at_xy(part_grids["hair_bangs_cheek_L"], cheek_L_bounds, key, ax_pt - eps, ay_pt)
        ux2, uy2 = eval_part_grid_at_xy(part_grids["hair_bangs_cheek_L"], cheek_L_bounds, key, ax_pt + eps, ay_pt)
        vx1, vy1 = eval_part_grid_at_xy(part_grids["hair_bangs_cheek_L"], cheek_L_bounds, key, ax_pt, ay_pt - eps)
        vx2, vy2 = eval_part_grid_at_xy(part_grids["hair_bangs_cheek_L"], cheek_L_bounds, key, ax_pt, ay_pt + eps)
        # 发丝纵轴 (0, 1) 变形后的切向偏转角
        t_x = (vx2 - vx1) / (2.0 * eps)
        t_y = 1.0 + (vy2 - vy1) / (2.0 * eps)
        hair_rot = math.atan2(-t_x, t_y)
        # 叠加 3D 球面滚转（右转抬头时向右上外缘顺旋、右转低头时向右下顺旋，使发卡紧贴发冠弧度）
        rot_angle = hair_rot * 1.15 - ax * ay * 0.20 + ax * 0.12
        cos_r = math.cos(rot_angle)
        sin_r = math.sin(rot_angle)

        # 远侧（ax > 0 右转）强透视压窄至 ~0.58 并略向头外侧靠齐，不再正面大面积遮挡远眼角
        scale_x = 1.0 - max(0.0, ax) * 0.40 + max(0.0, -ax) * 0.05
        scale_y = 1.0 - max(0.0, ax) * 0.06 - abs(ay) * 0.06
        # 远侧微向外推 4.5px 让发卡稳稳贴在头冠侧沿而不侵入眼眶
        out_nudge_x = max(0.0, ax) * 4.5
        out_nudge_y = -ay * 2.5

        def _star_fn(
            x: float,
            y: float,
            cdx_=cdx + out_nudge_x,
            cdy_=cdy + out_nudge_y,
            sx=scale_x,
            sy=scale_y,
            cr=cos_r,
            sr=sin_r,
        ) -> Tuple[float, float]:
            lx = (x - ax_pt) * sx
            ly = (y - ay_pt) * sy
            rx = lx * cr - ly * sr
            ry = lx * sr + ly * cr
            return cdx_ + rx - (x - ax_pt), cdy_ + ry - (y - ay_pt)

        star_grid[key] = fit_bezier_grid(parts_by_id["star_hairpin"]["bounds"], _star_fn)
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

                # 耳尖 3D 球面视角（保持远侧猫耳在大角度时仍优雅露出一半立体耳廓，不过度埋没）
                tip_dx, tip_dy = sphere_project(
                    x, y, 2.5, ax_, ay_,
                    yaw_scale=0.86,
                    pitch_scale=0.88,
                    squeeze_weight=0.58,
                    persp_weight=0.72,
                )
                tip_dx -= (x - ax0_) * far_ * 0.14 * tip_w
                tip_dx += s_ * far_ * 4.5 * tip_w
                tip_dx += (x - ax0_) * near_ * 0.05 * tip_w
                if ay_ < 0:
                    tip_dy += (-ay_) * (6.5 + 3.5 * tip_w)
                elif ay_ > 0:
                    tip_dy -= ay_ * (2.8 * (1.0 - 0.4 * tip_w))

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

    # 5.5 双耳 & 双耳环：
    #     核心防脱耳穿帮：耳朵内根直接焊死在已拟合的 face_base 对应耳根轮廓上（并向脸内咬入 5px），
    #     无论近侧还是远侧，耳朵永远紧贴脸颊、绝对不会裂开缝隙！
    face_b = parts_by_id["face_base"]["bounds"]
    for pid, sign, face_attach_x in (
        ("ear_R", -1, face_b["x"] + 5.0),               # 画面左侧脸沿内侧
        ("ear_L", 1, face_b["x"] + face_b["w"] - 5.0),  # 画面右侧脸沿内侧
    ):
        eb = parts_by_id[pid]["bounds"]
        ear_grid_set: Dict[str, Dict[str, List[float]]] = {}
        for key, ax, ay in POSES:
            is_far = max(0.0, ax * sign)
            is_near = max(0.0, -ax * sign)

            def _ear_anchored_fn(
                x: float,
                y: float,
                eb_=eb,
                s_=sign,
                fax_=face_attach_x,
                k_=key,
                ax_=ax,
                ay_=ay,
                far_=is_far,
                near_=is_near,
            ) -> Tuple[float, float]:
                u = clamp((x - eb_["x"]) / max(1.0, eb_["w"]), 0.0, 1.0)
                # u_outer = 0 为贴脸内根，1 为耳廓外缘
                u_outer = u if s_ > 0 else (1.0 - u)
                # 直接读取 face_base 拟合网格在该高度处的精确位移
                fdx, fdy = eval_part_grid_at_xy(
                    part_grids["face_base"],
                    face_b,
                    k_,
                    fax_,
                    clamp(y, face_b["y"] + 4.0, face_b["y"] + face_b["h"] - 4.0),
                )
                # 近侧：耳根咬紧脸颊绝不脱耳，外耳廓优雅露出展示立体耳廓
                # 远侧：整只耳顺势往脸后内收并压窄躲进脸廓后
                root_bite = s_ * (2.5 * near_ - 9.0 * far_)
                outer_spread = s_ * (6.0 * near_ - 11.0 * far_) * u_outer
                dx = fdx + root_bite + outer_spread
                dy = fdy - ay_ * 1.8 * u_outer
                return dx, dy

            ear_grid_set[key] = fit_bezier_grid(eb, _ear_anchored_fn)
        part_grids[pid] = ear_grid_set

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

    # 6) 动态层级翻转 + 远侧耳环柔和淡收（大角度背向转头时，远侧耳环退至侧发后并柔和淡隐）
    for p in rig["parts"]:
        pid = p["id"]
        if pid == "earring_R":
            p["zShiftByAngleX"] = {"neg": -4, "pos": 0, "threshold": 15}
            p["angleOpacity"] = {
                "x": {"minOpacity": 0.35, "maxOpacity": 1.0, "fadeInStart": -29, "fadeInEnd": -16}
            }
        elif pid == "earring_L":
            p["zShiftByAngleX"] = {"neg": 0, "pos": -4, "threshold": 15}
            p["angleOpacity"] = {
                "x": {"minOpacity": 0.35, "maxOpacity": 1.0, "fadeOutStart": 16, "fadeOutEnd": 29}
            }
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
    print(f"  绝对 X 坐标(右转)：脸左沿={face_l_x:.1f} < 远眼外角={eye_l_outer_x:.1f} < 脸右沿={face_r_x:.1f} < 发卡中心={star_cx:.1f}")
    # 左转(近侧为右侧)检查：耳朵必须咬进脸右沿，左包脸鬓角外沿必须盖住右太阳穴！
    face_r_leftturn = 494.3 + sample_part_at("face_base", "left", 494.3, 214.0)[0]
    ear_l_inner_leftturn = 467.4 + sample_part_at("ear_L", "left", 467.4, 214.0)[0]
    cheek_l_outer_leftturn = 517.7 + sample_part_at("hair_bangs_cheek_L", "left", 517.7, 155.0)[0]
    face_r_temple_leftturn = 494.3 + sample_part_at("face_base", "left", 494.3, 155.0)[0]
    print(f"  防穿帮检查(左转)：耳内沿={ear_l_inner_leftturn:.1f} <= 脸右沿={face_r_leftturn:.1f} (咬入 {face_r_leftturn - ear_l_inner_leftturn:+.1f}px)")
    print(f"  防露额检查(左转)：太阳穴脸沿={face_r_temple_leftturn:.1f} <= 鬓角外沿={cheek_l_outer_leftturn:.1f} (覆盖 {cheek_l_outer_leftturn - face_r_temple_leftturn:+.1f}px)")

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
