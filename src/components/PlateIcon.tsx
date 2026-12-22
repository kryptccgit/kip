import { createLucideIcon } from 'lucide-react';

// Boilerplate's own mark: a plate seen from above with a fork beside it. Drawn here, in the stroke the other rail icons use.
export const PlateIcon = createLucideIcon('Plate', [
  ['circle', { cx: '14.5', cy: '12', r: '7', key: 'rim' }],
  ['circle', { cx: '14.5', cy: '12', r: '4', key: 'well' }],
  ['path', { d: 'M2 3v4.5a1.75 1.75 0 0 0 3.5 0V3', key: 'tines' }],
  ['path', { d: 'M3.75 9.25V21', key: 'handle' }],
]);
