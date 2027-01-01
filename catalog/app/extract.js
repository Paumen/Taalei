import { sections } from './feedback.mjs?v=7333a0179f';
import { openEntries } from './feedback-store.js?v=b34ff6c682';
import { meta, saveFile } from './shared.js?v=66d24ae33f';

const NOTE = [
  'One extract per session, whatever was staged in the browser.',
  '"tags" holds the tag and kind edits: per tag, "add" ids join that tag\'s "models" in catalog/data/tags.json and "remove" ids leave it.',
  '"colours" holds colour marks per model, keyed by the hex the panel shows: "partial" is partly wrong, "wrong" is the wrong colour outright, "add" is a band the model does not carry and should.',
  '"comments" holds one free-text note per model.',
  '"flags" lists the flagged models.',
  '"views" holds, per commented model, the angle the panel was showing when the note was written: "view" and "fov" go straight to tools/renders/render.mjs --views and --fov, "zoom" is how far in the view was against the framing the panel chose, so above about 1.3 the note is about a detail, and "orbit" is what the panel reported.',
  '"judge" holds the verdicts from the Judge page: per model "ok", "fix" with its reasons, or "later", with the lint findings it had. "scope" names the list, kit or source judged.',
].join(' ');

const timeStamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);

let ownSections = () => ({});

export function setPageParts(sections) {
  ownSections = sections;
}

export const staged = () => sections(openEntries());

function buildExtract() {
  const page = document.title;
  const own = ownSections();
  return {
    tool: 'taalei catalog extract',
    page,
    version: meta('catalogus-versie'),
    built: meta('catalogus-gebouwd'),
    created: new Date().toISOString(),
    note: NOTE,
    ...staged(),
    ...own,
  };
}

export function downloadExtract() {
  saveFile(`taalei-extract-${timeStamp()}.json`, JSON.stringify(buildExtract(), null, 1) + '\n', 'application/json');
}
