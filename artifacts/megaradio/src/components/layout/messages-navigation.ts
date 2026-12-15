import { createContext } from 'react';

export const MessagesNavigationContext = createContext<{
  expanded: boolean;
  toggle: () => void;
} | null>(null);
