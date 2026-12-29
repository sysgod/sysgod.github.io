// The blocks of the page: one import and one line per block, nothing else is written here (Tools/Boards/AGENTS.md, "Новый блок").
import { useBlocks } from "./blocks.mjs";
import { lookBlock } from "./block_look.mjs";
import { shellBlock } from "./block_shell.mjs";
import { formatsBlock } from "./block_formats.mjs";
import { recordsBlock } from "./block_records.mjs";
import { docsBlock } from "./block_docs.mjs";
import { decksBlock } from "./block_decks.mjs";
import { diagramsBlock } from "./block_diagrams.mjs";
import { extrasBlock } from "./block_extras.mjs";
import { brandBlock } from "./block_brand.mjs";
import { sharingBlock } from "./block_sharing.mjs";
import { spacesBlock } from "./block_spaces.mjs";
import { homeBlock } from "./block_home.mjs";
import { galleryBlock } from "./block_gallery.mjs";
import { officeBlock } from "./block_office.mjs";
import { historyBlock } from "./block_history.mjs";
import { talkBlock } from "./block_talk.mjs";
import { dependBlock } from "./block_depend.mjs";
import { canvasBlock } from "./block_canvas.mjs";
import { exchangeBlock } from "./block_exchange.mjs";
import { careBlock } from "./block_care.mjs";
import { peopleBlock } from "./block_people.mjs";
import { apiBlock } from "./block_api.mjs";
import { appsBlock } from "./block_apps.mjs";
import { prototypesBlock } from "./block_prototypes.mjs";
import { meetingBlock } from "./block_meeting.mjs";
import { activitiesBlock } from "./block_activities.mjs";
import { aiBlock } from "./block_ai.mjs";

useBlocks([
  lookBlock,
  shellBlock,
  formatsBlock,
  recordsBlock,
  docsBlock,
  decksBlock,
  diagramsBlock,
  extrasBlock,
  brandBlock,
  sharingBlock,
  spacesBlock,
  homeBlock,
  galleryBlock,
  officeBlock,
  historyBlock,
  talkBlock,
  dependBlock,
  canvasBlock,
  exchangeBlock,
  careBlock,
  peopleBlock,
  apiBlock,
  appsBlock,
  prototypesBlock,
  meetingBlock,
  activitiesBlock,
  aiBlock,
]);
