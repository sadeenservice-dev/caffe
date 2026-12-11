import React, { createContext, useContext } from 'react';

export interface SplitPaneContextValue {
  isInSplitPane: boolean;
  paneId?: 'left' | 'right';
}

const SplitPaneContext = createContext<SplitPaneContextValue>({
  isInSplitPane: false,
});

export const SplitPaneProvider: React.FC<{
  value: SplitPaneContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <SplitPaneContext.Provider value={value}>
    {children}
  </SplitPaneContext.Provider>
);

export function useSplitPaneContext(): SplitPaneContextValue {
  return useContext(SplitPaneContext);
}
