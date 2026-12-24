import type { FacilityId } from './types';

/** 产线瓶颈 code → 应当高亮「生产瓶颈」的设施。 */
export function bottleneckFacility(code: string | null | undefined): FacilityId | null {
  switch (code) {
    case 'manual': return 'pad1';
    case 'no_transport':
    case 'transport':
    case 'buffer_full': return 'transport';
    case 'no_vab':
    case 'vab': return 'vab';
    case 'no_cryo':
    case 'cryo': return 'cryo';
    case 'factory': return 'factory';
    case 'depot_full': return 'pad1';
    default: return null;
  }
}

/** 该设施当前是否正是产出链短板（仅 warn 级瓶颈生效；ok/balanced 不高亮）。 */
export function isBottleneckFacility(
  fid: FacilityId,
  info: { code?: string; severity?: string } | null | undefined,
): boolean {
  if (!info || info.severity !== 'warn') return false;
  return bottleneckFacility(info.code) === fid;
}
