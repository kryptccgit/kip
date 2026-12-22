import { createContext, useContext } from 'react';

/** The thread a transcript shows: for anything inside it that asks the app about that thread (a file reference, a turn's receipt). Empty outside a transcript. */
export const ThreadId = createContext('');
export const useThreadId = (): string => useContext(ThreadId);
