import { gameTheme } from './gameTheme';
import { knowledgeEntries } from './knowledge';
import type { KnowledgeEntry, ThemePack } from '../types';

export const backendCyberTheme: ThemePack<KnowledgeEntry> = { ...gameTheme, knowledgeEntries };
