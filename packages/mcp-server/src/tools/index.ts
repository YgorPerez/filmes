import type { Tool } from '../tool.ts'
import {
  answerBillboardTool,
  billboardTool,
  confirmTonightTool,
  deleteSessionTool,
  editAttendeesTool,
  editSessionRequestTool,
  openSessionsTool,
  recordFeedbackTool,
  recordSeenTool,
  verifyAnswerTool,
} from './sessions.ts'
import {
  browseCatalogTool,
  contentNotesTool,
  filmDetailsTool,
  releasesTool,
  sagaFilmsTool,
  watchOrderTool,
  searchCatalogTool,
  searchSagasTool,
  searchTagsTool,
} from './catalog.ts'
import {
  consultTool,
  evaluateTool,
  exportTool,
  importQueueTool,
  importTool,
} from './admin.ts'
import {
  failureLinkTool,
  failuresTool,
  setFailureStateTool,
} from './failures.ts'
import {
  historyTool,
  householdTool,
  listAddFilmTool,
  listCreateTool,
  listsTool,
  personTool,
  statsTool,
} from './people.ts'
import {
  recommendTool,
  shelvesTool,
  surpriseTool,
  tipTool,
} from './recommendation.ts'

// The served tools, in the order `tools/list` shows them.

export const TOOLS: ReadonlyArray<Tool> = [
  openSessionsTool,
  recommendTool,
  billboardTool,
  answerBillboardTool,
  verifyAnswerTool,
  confirmTonightTool,
  surpriseTool,
  recordFeedbackTool,
  editAttendeesTool,
  editSessionRequestTool,
  deleteSessionTool,
  searchCatalogTool,
  contentNotesTool,
  releasesTool,
  shelvesTool,
  tipTool,
  filmDetailsTool,
  browseCatalogTool,
  searchTagsTool,
  personTool,
  statsTool,
  householdTool,
  historyTool,
  listCreateTool,
  listAddFilmTool,
  listsTool,
  searchSagasTool,
  sagaFilmsTool,
  watchOrderTool,
  recordSeenTool,
  importTool,
  importQueueTool,
  exportTool,
  consultTool,
  evaluateTool,
  failuresTool,
  setFailureStateTool,
  failureLinkTool,
] as ReadonlyArray<Tool>
