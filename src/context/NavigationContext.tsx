import React, { useContext } from 'react';

export interface NavigationContextValue {
  canGoBack: boolean;
  goBack: () => void;
}

export const NavigationContext = React.createContext<NavigationContextValue | null>(null);

export function useBackNavigation(): NavigationContextValue | null {
  return useContext(NavigationContext);
}
