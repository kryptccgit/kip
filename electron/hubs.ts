// Every Krypt app plugin that hands a thread its own MCP server (krypthub.ts). Add a new one here and in shared/plugins.ts.
import { hub as marketo } from './marketo';
import { hub as editor } from './kryptedit';

export const HUBS = [marketo, editor];
