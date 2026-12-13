import { createContext, useContext } from 'react';
import type { Me } from './types';

export interface MeInfo {
  me: Me;
  isBarista: boolean;
  isGuest: boolean;
}

export const MeContext = createContext<MeInfo | undefined>(undefined);

export function useMe(): MeInfo {
  const m = useContext(MeContext);
  if (!m) throw new Error('useMe outside the app');
  return m;
}
