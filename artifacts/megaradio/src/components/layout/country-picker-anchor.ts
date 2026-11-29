import { createContext } from 'react';

export const CountryPickerAnchorContext = createContext<{
  anchor: HTMLButtonElement | null;
  setAnchor: (anchor: HTMLButtonElement | null) => void;
} | null>(null);
