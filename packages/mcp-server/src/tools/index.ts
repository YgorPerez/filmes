// The served tools, in the order `tools/list` shows them. A new tool is a
// file in this folder and a line here.

import type { Tool } from '../tool.ts'
import answerBillboard from './answer-billboard.ts'
import billboard from './billboard.ts'
import browseCatalog from './browse-catalog.ts'
import confirmTonight from './confirm-tonight.ts'
import consult from './consult.ts'
import contentNotes from './content-notes.ts'
import deleteSession from './delete-session.ts'
import diaryAdd from './diary-add.ts'
import diaryList from './diary-list.ts'
import editAttendees from './edit-attendees.ts'
import editSessionRequest from './edit-session-request.ts'
import evaluate from './evaluate.ts'
import exportTool from './export.ts'
import household from './household.ts'
import importQueue from './import-queue.ts'
import importTool from './import.ts'
import listAddFilm from './list-add-film.ts'
import listCreate from './list-create.ts'
import lists from './lists.ts'
import openSessions from './open-sessions.ts'
import person from './person.ts'
import recommend from './recommend.ts'
import recordFeedback from './record-feedback.ts'
import filmDetails from './film-details.ts'
import recordSeen from './record-seen.ts'
import releases from './releases.ts'
import sagaFilms from './saga-films.ts'
import searchCatalog from './search-catalog.ts'
import searchSagas from './search-sagas.ts'
import stats from './stats.ts'
import searchTags from './search-tags.ts'
import shelves from './shelves.ts'
import surprise from './surprise.ts'
import tip from './tip.ts'
import verifyAnswer from './verify-answer.ts'

export const TOOLS: ReadonlyArray<Tool> = [
  openSessions,
  recommend,
  billboard,
  answerBillboard,
  verifyAnswer,
  confirmTonight,
  surprise,
  recordFeedback,
  editAttendees,
  editSessionRequest,
  deleteSession,
  searchCatalog,
  contentNotes,
  releases,
  shelves,
  tip,
  filmDetails,
  browseCatalog,
  searchTags,
  person,
  stats,
  household,
  diaryAdd,
  diaryList,
  listCreate,
  listAddFilm,
  lists,
  searchSagas,
  sagaFilms,
  recordSeen,
  importTool,
  importQueue,
  exportTool,
  consult,
  evaluate,
] as ReadonlyArray<Tool>
