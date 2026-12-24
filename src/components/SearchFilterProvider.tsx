'use client';

import { createContext, useContext, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { usePathname } from 'next/navigation';

export type SearchType = 'Posts' | 'Users' | 'Hashtags' | 'Settings' | null;

type SearchFilterContextValue = {
  searchType: SearchType;
  setSearchType: Dispatch<SetStateAction<SearchType>>;
  searchQuery: string;
  setSearchQuery: Dispatch<SetStateAction<string>>;
};

const SearchFilterContext = createContext<SearchFilterContextValue | null>(null);

export function SearchFilterProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [searchType, setSearchType] = useState<SearchType>(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (pathname !== '/search') {
      setSearchType(null);
      setSearchQuery('');
    }
  }, [pathname]);

  return (
    <SearchFilterContext.Provider value={{ searchType, setSearchType, searchQuery, setSearchQuery }}>
      {children}
    </SearchFilterContext.Provider>
  );
}

export function useSearchFilter() {
  const context = useContext(SearchFilterContext);
  if (!context) {
    throw new Error('useSearchFilter must be used within a SearchFilterProvider');
  }
  return context;
}
