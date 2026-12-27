import { createContext, useContext } from 'react';
export const Language = createContext<() => void>(null);
export const useLanguage = () => useContext(Language);
