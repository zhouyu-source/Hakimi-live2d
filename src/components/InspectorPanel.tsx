import React, { useCallback, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Info,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Search,
  Sliders,
  Volume2,
  Wind,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  type Live2DPartMeta,
  type ParamDefinition,
  type ParamGroupId,
  type ParamId,
  type ParamValues,
  type PhysicsConfig,
  type RigCapabilities,
  type RigManifest,
} from '../types/live2d';
import { StudioSlider } from './StudioSlider';
import { useI18n } from '../i18n/translations';
import { PartPreviewModal } from './PartPreviewModal';
import { SpeechPanel, useSpeechDict } from './SpeechPanel';
import { useStudioExtras } from './studioI18nExtras';
import {
  buildPhysicsToggleItems,
  filterAndGroupParts,
  filterParamDefinitionsForCapabilities,
} from './studioPanelModel';

export type InspectorTab = 'params' | 'parts' | 'physics' | 'speech';
type PartFilter = 'all' | 'face' | 'hair' | 'body' | 'accessory';

interface InspectorPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  tab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  capabilities: RigCapabilities;
  params: ParamValues;
  onChangeParam: (id: ParamId, value: number) => void;
  onResetParams: () => void;
  manifest: RigManifest | null;
  partStates: Record<string, { visible: boolean; opacity: number }>;
  onChangePartState: (id: string, patch: { visible?: boolean; opacity?: number }) => void;
  onTogglePartGroup: (groupLabel: string, partIds: string[], visible: boolean) => void;
  onResetParts: () => void;
  physicsConfig: PhysicsConfig;
  onChangePhysics: (patch: Partial<PhysicsConfig>) => void;
  onResetPhysics: () => void;
  onExportRigJson: () => void;
}

const PARAM_GROUP_ORDER: ParamGroupId[] = ['head', 'eyes', 'mouth', 'brows', 'body', 'physics'];
const PART_GROUP_ORDER: Live2DPartMeta['group'][] = ['face', 'head', 'hair', 'accessory', 'body'];
const PART_FILTERS: PartFilter[] = ['all', 'face', 'hair', 'body', 'accessory'];

const ParamSliderRow: React.FC<{
  def: ParamDefinition;
  label: string;
  value: number;
  onChangeParam: (id: ParamId, value: number) => void;
}> = React.memo(({ def, label, value, onChangeParam }) => {
  const handleChange = useCallback(
    (v: number) => onChangeParam(def.id, v),
    [def.id, onChangeParam]
  );

  return (
    <StudioSlider
      label={label}
      value={value}
      min={def.min}
      max={def.max}
      step={def.step}
      defaultValue={def.defaultValue}
      unit={def.unit}
      readOnly={def.readOnlyPhysics}
      onChange={handleChange}
    />
  );
});

const PartLayerRow: React.FC<{
  part: Live2DPartMeta;
  label: string;
  visible: boolean;
  opacity: number;
  maskBadge: string;
  previewTitle: string;
  onPreview: (id: string) => void;
  onChangePartState: (id: string, patch: { visible?: boolean; opacity?: number }) => void;
}> = React.memo(
  ({
    part,
    label,
    visible,
    opacity,
    maskBadge,
    previewTitle,
    onPreview,
    onChangePartState,
  }) => (
    <div
      className="part-row-optimized px-2.5 py-2 flex flex-col gap-1 transition-opacity"
      style={{
        borderColor: 'var(--hig-separator)',
        opacity: visible ? 1 : 0.48,
      }}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPreview(part.id)}
          title={previewTitle}
          className="group relative w-8 h-8 rounded-[7px] checker-backdrop overflow-hidden flex items-center justify-center shrink-0 cursor-pointer"
        >
          <img
            src={part.src}
            alt={label}
            loading="lazy"
            decoding="async"
            className="max-w-full max-h-full object-contain transition-transform group-hover:scale-110"
          />
        </button>

        <div
          onClick={() => onPreview(part.id)}
          className="flex-1 min-w-0 cursor-pointer"
          title={previewTitle}
        >
          <div className="flex items-center gap-1.5">
            <span className="text-[11.5px] font-medium truncate">{label}</span>
            <span className="font-mono-num text-[10px] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
              Z{part.zIndex}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
            <span className="font-mono-num">
              {part.meshCols}×{part.meshRows}
            </span>
            {part.clipBy && <span>· {maskBadge}</span>}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onPreview(part.id)}
          aria-label={previewTitle}
          title={previewTitle}
          className="md3-interactive w-6.5 h-6.5 rounded-full flex items-center justify-center cursor-pointer shrink-0 hover:bg-black/5 dark:hover:bg-white/10"
          style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
        >
          <ZoomIn className="w-3 h-3" />
        </button>

        <button
          type="button"
          onClick={() => onChangePartState(part.id, { visible: !visible })}
          className="md3-interactive w-7 h-7 rounded-full flex items-center justify-center cursor-pointer shrink-0 hover:bg-black/5 dark:hover:bg-white/10"
          style={{
            color: visible ? 'var(--md-sys-color-on-surface)' : 'var(--md-sys-color-outline)',
          }}
        >
          {visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>
      </div>

      {visible && (
        <div className="flex items-center gap-2 pl-0.5">
          <input
            type="range"
            className="studio-slider"
            min={0}
            max={1}
            step={0.02}
            value={opacity}
            onChange={(e) => onChangePartState(part.id, { opacity: parseFloat(e.target.value) })}
          />
          <span className="font-mono-num text-[10px] w-8 text-right text-[var(--md-sys-color-on-surface-variant)]">
            {Math.round(opacity * 100)}%
          </span>
        </div>
      )}
    </div>
  )
);

export const InspectorPanel: React.FC<InspectorPanelProps> = React.memo(
  ({
    open,
    onToggleOpen,
    tab,
    onChangeTab,
    capabilities,
    params,
    onChangeParam,
    onResetParams,
    manifest,
    partStates,
    onChangePartState,
    onTogglePartGroup,
    onResetParts,
    physicsConfig,
    onChangePhysics,
    onResetPhysics,
    onExportRigJson,
  }) => {
    const { locale, t, getPartLabel } = useI18n();
    const speechDict = useSpeechDict();
    const extras = useStudioExtras(locale);
    const [partFilter, setPartFilter] = useState<PartFilter>('all');
    const [partQuery, setPartQuery] = useState('');
    const [previewPartId, setPreviewPartId] = useState<string | null>(null);
    const [collapsedParamGroups, setCollapsedParamGroups] = useState<Record<string, boolean>>({
      brows: true,
      physics: true,
    });
    // Default all 5 layer groups collapsed for clean 117-part browsing & zero initial DOM flood
    const [collapsedPartGroups, setCollapsedPartGroups] = useState<Record<string, boolean>>({
      face: true,
      head: true,
      hair: true,
      accessory: true,
      body: true,
    });

    const toggleParamGroup = useCallback(
      (id: string) => setCollapsedParamGroups((prev) => ({ ...prev, [id]: !prev[id] })),
      []
    );

    const togglePartGroup = useCallback(
      (group: Live2DPartMeta['group']) =>
        setCollapsedPartGroups((prev) => ({ ...prev, [group]: !prev[group] })),
      []
    );

    const handleClosePreview = useCallback(() => setPreviewPartId(null), []);

    const { filteredParts, groupedParts } = useMemo(
      () => filterAndGroupParts(manifest?.parts, partFilter, partQuery, getPartLabel),
      [manifest?.parts, partFilter, partQuery, getPartLabel]
    );

    const autoExpandAllGroups = partQuery.trim().length > 0 || partFilter !== 'all';

    const setAllPartGroups = (collapsed: boolean) => {
      const next: Record<string, boolean> = {};
      for (const g of PART_GROUP_ORDER) next[g] = collapsed;
      setCollapsedPartGroups(next);
    };

    const physicsToggles = useMemo(
      () =>
        buildPhysicsToggleItems(capabilities, {
          physicsEngine: t.physicsEngine,
          autoBreath: t.autoBreath,
          autoBlink: t.autoBlink,
          ledGlow: t.ledGlow,
        }),
      [capabilities, t.autoBlink, t.autoBreath, t.ledGlow, t.physicsEngine]
    );

    return (
      <>
        {/* Collapsed Floating Pill Trigger */}
        {!open && (
          <button
            type="button"
            onClick={onToggleOpen}
            title={extras.expandInspector}
            aria-label={extras.expandInspector}
            className="fixed top-[76px] right-3 z-20 h-9.5 px-3 rounded-full hig-material md3-interactive flex items-center gap-2 cursor-pointer"
            style={{ color: 'var(--md-sys-color-on-surface)' }}
          >
            <PanelRightOpen className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
            <span className="text-[12px] font-semibold">{extras.inspectorTitle}</span>
            <kbd className="studio-kbd">I</kbd>
          </button>
        )}

        <aside
          aria-hidden={!open}
          className="fixed top-[76px] bottom-3 right-3 z-20 w-[312px] rounded-[20px] hig-material flex flex-col overflow-hidden transition-all duration-250 ease-out"
          style={{
            transform: open ? 'translateX(0)' : 'translateX(calc(100% + 20px))',
            opacity: open ? 1 : 0,
            pointerEvents: open ? 'auto' : 'none',
          }}
        >
          {/* Segmented Inspector Tabs + Collapse Button */}
          <div
            className="p-2 border-b flex items-center gap-1"
            style={{ borderColor: 'var(--hig-separator)' }}
          >
            {(
              [
                { id: 'params', label: t.tabParams, icon: <Sliders className="w-3 h-3" /> },
                { id: 'parts', label: t.tabParts, icon: <Layers className="w-3 h-3" /> },
                { id: 'physics', label: t.tabPhysics, icon: <Wind className="w-3 h-3" /> },
                { id: 'speech', label: speechDict.tab, icon: <Volume2 className="w-3 h-3" /> },
              ] as const
            ).map((tItem) => {
              const active = tab === tItem.id;
              return (
                <button
                  key={tItem.id}
                  type="button"
                  onClick={() => onChangeTab(tItem.id)}
                  className="md3-interactive flex-1 min-w-0 h-8 px-1 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                  style={{
                    background: active ? 'var(--md-sys-color-primary-container)' : 'transparent',
                    color: active
                      ? 'var(--md-sys-color-on-primary-container)'
                      : 'var(--md-sys-color-on-surface-variant)',
                  }}
                >
                  <span className="shrink-0">{tItem.icon}</span>
                  <span className="truncate">{tItem.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={onToggleOpen}
              title={extras.collapseInspector}
              aria-label={extras.collapseInspector}
              className="md3-interactive w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              style={{
                background: 'var(--md-sys-color-surface-container)',
                color: 'var(--md-sys-color-on-surface-variant)',
              }}
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Tab Body */}
          <div className="flex-1 overflow-y-auto studio-scroll p-3">
            {tab === 'params' && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    {t.doubleClickReset}
                  </span>
                  <button
                    type="button"
                    onClick={onResetParams}
                    title={`${t.reset} (R)`}
                    className="md3-interactive flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer shrink-0"
                    style={{
                      background: 'var(--md-sys-color-surface-container-high)',
                      color: 'var(--md-sys-color-on-surface)',
                    }}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t.reset}</span>
                  </button>
                </div>

                {PARAM_GROUP_ORDER.map((groupId) => {
                  const items = filterParamDefinitionsForCapabilities(groupId, capabilities);
                  const isCollapsed = !!collapsedParamGroups[groupId];
                  return (
                    <div
                      key={groupId}
                      className="rounded-[14px] overflow-hidden"
                      style={{
                        background: 'var(--md-sys-color-surface-container-low)',
                        border: '1px solid var(--md-sys-color-outline-variant)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => toggleParamGroup(groupId)}
                        className="w-full px-3 py-2 flex items-center justify-between text-left cursor-pointer hover:opacity-90"
                        style={{ background: 'var(--md-sys-color-surface-container)' }}
                      >
                        <span className="text-[12px] font-semibold">{t.paramGroups[groupId]}</span>
                        {isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)]" />
                        )}
                      </button>

                      {!isCollapsed && (
                        <div className="px-3 py-1.5 flex flex-col gap-0.5">
                          {items.map((def) => (
                            <ParamSliderRow
                              key={def.id}
                              def={def}
                              label={t.paramLabels[def.id] ?? def.labelZh}
                              value={params[def.id]}
                              onChangeParam={onChangeParam}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {tab === 'parts' && (
              <div className="flex flex-col gap-2">
                {/* Search box */}
                <div
                  className="h-8.5 px-2.5 rounded-full flex items-center gap-1.5"
                  style={{
                    background: 'var(--md-sys-color-surface-container)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                >
                  <Search className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)] shrink-0" />
                  <input
                    type="text"
                    value={partQuery}
                    onChange={(e) => setPartQuery(e.target.value)}
                    placeholder={extras.searchLayersPlaceholder}
                    className="flex-1 bg-transparent text-[11.5px] outline-none min-w-0 placeholder:text-[var(--md-sys-color-on-surface-variant)]"
                    style={{ color: 'var(--md-sys-color-on-surface)' }}
                  />
                  {partQuery && (
                    <button
                      type="button"
                      onClick={() => setPartQuery('')}
                      aria-label={extras.clearSearch}
                      className="w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3 text-[var(--md-sys-color-on-surface-variant)]" />
                    </button>
                  )}
                </div>

                {/* Count + Reset + Export */}
                <div className="flex items-center justify-between gap-1 px-0.5">
                  <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    {t.layersCount} ({filteredParts.length})
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onResetParts}
                      className="md3-interactive flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium cursor-pointer"
                      style={{
                        background: 'var(--md-sys-color-surface-container-high)',
                        color: 'var(--md-sys-color-on-surface)',
                      }}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{t.reset}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onExportRigJson}
                      className="md3-interactive flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer"
                      style={{
                        background: 'var(--md-sys-color-primary-container)',
                        color: 'var(--md-sys-color-on-primary-container)',
                      }}
                    >
                      <Download className="w-3 h-3" />
                      <span>{t.exportJson}</span>
                    </button>
                  </div>
                </div>

                {/* Filter pills + Expand/Collapse All */}
                <div className="flex items-center justify-between gap-1 flex-wrap pb-0.5">
                  <div className="flex items-center gap-1 flex-wrap">
                    {PART_FILTERS.map((fid) => {
                      const active = partFilter === fid;
                      const filterLabel =
                        fid === 'all'
                          ? t.filterAll
                          : fid === 'face'
                            ? t.filterFace
                            : fid === 'hair'
                              ? t.filterHair
                              : fid === 'body'
                                ? t.filterBody
                                : t.filterAccessory;
                      return (
                        <button
                          key={fid}
                          type="button"
                          onClick={() => setPartFilter(fid)}
                          className="md3-interactive px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer"
                          style={{
                            background: active
                              ? 'var(--md-sys-color-secondary-container)'
                              : 'var(--md-sys-color-surface-container)',
                            color: active
                              ? 'var(--md-sys-color-on-secondary-container)'
                              : 'var(--md-sys-color-on-surface-variant)',
                            border: '1px solid var(--md-sys-color-outline-variant)',
                          }}
                        >
                          {filterLabel}
                        </button>
                      );
                    })}
                  </div>

                  {!autoExpandAllGroups && groupedParts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const anyOpen = groupedParts.some((g) => !collapsedPartGroups[g.group]);
                        setAllPartGroups(anyOpen);
                      }}
                      className="text-[10.5px] font-medium px-1.5 py-0.5 rounded cursor-pointer hover:underline"
                      style={{ color: 'var(--md-sys-color-primary)' }}
                    >
                      {groupedParts.some((g) => !collapsedPartGroups[g.group])
                        ? extras.collapseAll
                        : extras.expandAll}
                    </button>
                  )}
                </div>

                {groupedParts.length === 0 ? (
                  <div className="py-8 text-center text-[12px] text-[var(--md-sys-color-on-surface-variant)]">
                    {extras.noMatchingLayers}
                  </div>
                ) : (
                  groupedParts.map(({ group, items }) => {
                    const isCollapsed = autoExpandAllGroups ? false : !!collapsedPartGroups[group];
                    const visibleCount = items.reduce(
                      (acc, p) => acc + ((partStates[p.id]?.visible ?? true) ? 1 : 0),
                      0
                    );
                    const allVisible = visibleCount === items.length;
                    const groupLabel = extras.partGroupLabels[group];

                    return (
                      <div
                        key={group}
                        className="rounded-[14px] overflow-hidden"
                        style={{
                          background: 'var(--md-sys-color-surface-container-low)',
                          border: '1px solid var(--md-sys-color-outline-variant)',
                        }}
                      >
                        <div
                          className="px-2.5 py-1.5 flex items-center justify-between gap-1"
                          style={{ background: 'var(--md-sys-color-surface-container)' }}
                        >
                          <button
                            type="button"
                            onClick={() => togglePartGroup(group)}
                            className="flex-1 min-w-0 py-0.5 flex items-center gap-1.5 text-left cursor-pointer hover:opacity-90"
                          >
                            {isCollapsed ? (
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)] shrink-0" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)] shrink-0" />
                            )}
                            <span className="text-[12px] font-semibold truncate">{groupLabel}</span>
                            <span className="font-mono-num text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
                              {allVisible ? items.length : `${visibleCount}/${items.length}`}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onTogglePartGroup(
                                groupLabel,
                                items.map((p) => p.id),
                                visibleCount === 0
                              )
                            }
                            title={extras.toggleGroupVisibility}
                            aria-label={`${extras.toggleGroupVisibility}: ${groupLabel}`}
                            className="md3-interactive w-7 h-7 rounded-full flex items-center justify-center cursor-pointer shrink-0 hover:bg-black/5 dark:hover:bg-white/10"
                            style={{
                              color:
                                visibleCount > 0
                                  ? 'var(--md-sys-color-on-surface)'
                                  : 'var(--md-sys-color-outline)',
                            }}
                          >
                            {visibleCount > 0 ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        {!isCollapsed && (
                          <div className="divide-y" style={{ borderColor: 'var(--hig-separator)' }}>
                            {items.map((part) => {
                              const st = partStates[part.id] ?? { visible: true, opacity: 1 };
                              return (
                                <PartLayerRow
                                  key={part.id}
                                  part={part}
                                  label={getPartLabel(part)}
                                  visible={st.visible}
                                  opacity={st.opacity}
                                  maskBadge={t.maskBadge}
                                  previewTitle={t.previewLayer}
                                  onPreview={setPreviewPartId}
                                  onChangePartState={onChangePartState}
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {tab === 'physics' && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                    {t.physicsEngine}
                  </span>
                  <button
                    type="button"
                    onClick={onResetPhysics}
                    className="md3-interactive flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer shrink-0"
                    style={{
                      background: 'var(--md-sys-color-surface-container-high)',
                      color: 'var(--md-sys-color-on-surface)',
                    }}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{extras.resetPhysics}</span>
                  </button>
                </div>

                {!capabilities.ledGlow && (
                  <div
                    className="px-3 py-2 rounded-[12px] flex items-center gap-2 text-[11px]"
                    style={{
                      background: 'var(--md-sys-color-secondary-container)',
                      color: 'var(--md-sys-color-on-secondary-container)',
                    }}
                  >
                    <Info className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.characterNoLedHint}</span>
                  </div>
                )}

                <div
                  className="rounded-[14px] overflow-hidden divide-y"
                  style={{
                    background: 'var(--md-sys-color-surface-container-low)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                    borderColor: 'var(--md-sys-color-outline-variant)',
                  }}
                >
                  {physicsToggles.map((item) => {
                    const on = physicsConfig[item.key];
                    return (
                      <div
                        key={item.key}
                        className="px-3 py-2.5 flex items-center justify-between gap-2"
                        style={{ borderColor: 'var(--hig-separator)' }}
                      >
                        <span className="text-[12px] font-medium">{item.title}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          onClick={() => onChangePhysics({ [item.key]: !on })}
                          className="relative w-10 h-5.5 rounded-full transition-colors cursor-pointer shrink-0"
                          style={{
                            background: on
                              ? 'var(--md-sys-color-primary)'
                              : 'var(--md-sys-color-surface-container-highest)',
                          }}
                        >
                          <span
                            className="absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-transform"
                            style={{
                              transform: on ? 'translateX(18px)' : 'translateX(0)',
                            }}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div
                  className="rounded-[14px] p-3 flex flex-col gap-0.5"
                  style={{
                    background: 'var(--md-sys-color-surface-container-low)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                >
                  <StudioSlider
                    label={t.eyeJelly}
                    value={physicsConfig.eyeJellyIntensity}
                    min={0}
                    max={2.0}
                    step={0.05}
                    defaultValue={1.15}
                    onChange={(v) => onChangePhysics({ eyeJellyIntensity: v })}
                  />
                  <StudioSlider
                    label={t.clothIntensity}
                    value={physicsConfig.clothIntensity}
                    min={0}
                    max={2.0}
                    step={0.05}
                    defaultValue={1.15}
                    onChange={(v) => onChangePhysics({ clothIntensity: v })}
                  />
                  <StudioSlider
                    label={t.hairStiffness}
                    value={physicsConfig.hairStiffness}
                    min={0.2}
                    max={2.0}
                    step={0.05}
                    defaultValue={1.0}
                    onChange={(v) => onChangePhysics({ hairStiffness: v })}
                  />
                  <StudioSlider
                    label={t.hairDamping}
                    value={physicsConfig.hairDamping}
                    min={0.2}
                    max={1.5}
                    step={0.05}
                    defaultValue={0.72}
                    onChange={(v) => onChangePhysics({ hairDamping: v })}
                  />
                  <StudioSlider
                    label={t.earBounce}
                    value={physicsConfig.earBounce}
                    min={0}
                    max={2.0}
                    step={0.05}
                    defaultValue={1.1}
                    onChange={(v) => onChangePhysics({ earBounce: v })}
                  />
                  {capabilities.bust && (
                    <>
                      <StudioSlider
                        label={t.bustIntensity}
                        value={physicsConfig.bustIntensity}
                        min={0}
                        max={2.0}
                        step={0.05}
                        defaultValue={1.0}
                        onChange={(v) => onChangePhysics({ bustIntensity: v })}
                      />
                      <StudioSlider
                        label={t.bustSoftness}
                        value={physicsConfig.bustSoftness}
                        min={0.5}
                        max={1.8}
                        step={0.05}
                        defaultValue={1.0}
                        onChange={(v) => onChangePhysics({ bustSoftness: v })}
                      />
                    </>
                  )}
                  <StudioSlider
                    label={t.breathSpeed}
                    value={physicsConfig.breathSpeed}
                    min={0.4}
                    max={2.0}
                    step={0.05}
                    defaultValue={1.0}
                    onChange={(v) => onChangePhysics({ breathSpeed: v })}
                  />
                  <StudioSlider
                    label={t.blinkInterval}
                    value={physicsConfig.blinkInterval}
                    min={1.5}
                    max={7.0}
                    step={0.1}
                    defaultValue={3.4}
                    unit="s"
                    onChange={(v) => onChangePhysics({ blinkInterval: v })}
                  />
                </div>
              </div>
            )}

            {tab === 'speech' && <SpeechPanel />}
          </div>
        </aside>

        <PartPreviewModal
          parts={filteredParts}
          activePartId={previewPartId}
          onSelectPart={setPreviewPartId}
          onClose={handleClosePreview}
        />
      </>
    );
  }
);
