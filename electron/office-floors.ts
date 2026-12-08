import type {Department} from './types';
import {ventureHeadquarters, VENTURE_HQ} from './venture-types';

const INTERACTIVE_HQ = '인터랙티브 제작 본부';

export interface OfficeFloor {
  number: number;
  kind: 'lounge' | 'interactive' | 'department' | 'venture';
  name: string;
  department?: Department;
}

export function officeBuildingFloors(departments: readonly Department[]): OfficeFloor[] {
  const normalized = (name: string) => name.replace(/\s/g, '');
  const interactiveName = normalized(INTERACTIVE_HQ);
  const interactiveMatches = departments.filter(department => normalized(department.name).endsWith(interactiveName));
  const interactive = interactiveMatches.find(department => normalized(department.name) === interactiveName)
    ?? (interactiveMatches.length === 1 ? interactiveMatches[0] : undefined);
  const venture = ventureHeadquarters(departments);
  const middle = departments.filter(department => department.id !== interactive?.id && department.id !== venture?.id);

  return [
    {number: 1, kind: 'lounge', name: '회사 라운지'},
    {number: 2, kind: 'interactive', name: interactive?.name ?? INTERACTIVE_HQ, department: interactive},
    ...middle.map((department, index): OfficeFloor => ({
      number: index + 3,
      kind: 'department',
      name: department.name,
      department,
    })),
    {number: middle.length + 3, kind: 'venture', name: venture?.name ?? VENTURE_HQ, department: venture},
  ];
}
