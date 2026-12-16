import { PARAM_DEFINITIONS, type Live2DPartMeta, type ParamDefinition, type ParamGroupId } from '../types/live2d';
import type { RigCapabilities } from '../characters/types';

export const PARAM_GROUP_ORDER: readonly ParamGroupId[] = ['head', 'eyes', 'mouth', 'brows', 'body'];
export const PART_GROUP_ORDER: readonly Live2DPartMeta['group'][] = ['hair', 'head', 'face', 'accessory', 'body'];

export interface PhysicsToggleItem {
  key: 'enabled' | 'breathEnabled' | 'autoBlink' | 'ledPulse';
  title: string;
}

export function filterParamDefinitionsForCapabilities(
  groupId: ParamGroupId,
  capabilities: RigCapabilities
): ParamDefinition[] {
  return PARAM_DEFINITIONS.filter((def) => {
    if (def.group !== groupId) return false;
    if (!capabilities.ledGlow && def.id === 'ParamCatEarGlow') return false;
    if (!capabilities.whaleTail && def.id === 'ParamTailSway') return false;
    if (!capabilities.bust && (def.id === 'ParamBustX' || def.id === 'ParamBustY')) return false;
    if (!capabilities.starryEyes && def.id === 'ParamEyeStarry') return false;
    if (!capabilities.droolMouth && def.id === 'ParamMouthDrool') return false;
    if (
      !capabilities.articulatedLegs &&
      (def.id === 'ParamLegSpread' || def.id === 'ParamLegStep')
    ) {
      return false;
    }
    return true;
  });
}

export function buildPhysicsToggleItems(
  capabilities: RigCapabilities,
  labels: {
    physicsEngine: string;
    autoBreath: string;
    autoBlink: string;
    ledGlow: string;
  }
): PhysicsToggleItem[] {
  const items: PhysicsToggleItem[] = [
    { key: 'enabled', title: labels.physicsEngine },
    { key: 'breathEnabled', title: labels.autoBreath },
    { key: 'autoBlink', title: labels.autoBlink },
  ];
  if (capabilities.ledGlow) {
    items.push({ key: 'ledPulse', title: labels.ledGlow });
  }
  return items;
}

export function filterAndGroupParts(
  parts: readonly Live2DPartMeta[] | undefined,
  partFilter: 'all' | 'hair' | 'face' | 'accessory' | 'body',
  partQuery: string,
  getPartLabel: (p: Live2DPartMeta) => string
): {
  filteredParts: Live2DPartMeta[];
  groupedParts: Array<{ group: Live2DPartMeta['group']; items: Live2DPartMeta[] }>;
} {
  if (!parts) {
    return { filteredParts: [], groupedParts: [] };
  }
  const q = partQuery.trim().toLowerCase();
  const filteredParts = [...parts]
    .sort((a, b) => b.zIndex - a.zIndex)
    .filter((p) => {
      if (partFilter === 'face') {
        if (p.group !== 'face' && p.group !== 'head') return false;
      } else if (partFilter !== 'all' && p.group !== partFilter) {
        return false;
      }
      if (!q) return true;
      const label = getPartLabel(p).toLowerCase();
      return (
        label.includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.nameZh.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });

  const buckets = new Map<Live2DPartMeta['group'], Live2DPartMeta[]>();
  for (const g of PART_GROUP_ORDER) buckets.set(g, []);
  for (const p of filteredParts) {
    buckets.get(p.group)?.push(p);
  }
  const groupedParts = PART_GROUP_ORDER.map((group) => ({
    group,
    items: buckets.get(group) ?? [],
  })).filter((entry) => entry.items.length > 0);

  return { filteredParts, groupedParts };
}
