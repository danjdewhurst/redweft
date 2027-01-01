// What each server must show. A case is the status of a direct visit or the
// requests of a soft visit, and then what a reader sees.
const berths = 'The berth list is closed | Try again', office = 'The harbour office is closed | Try again';
const wait = 'Tides | Waiting for the tide';

const redweft = {
  'page, no scripts': [200, 'Berth 7'],
  'page, direct': [200, 'Berth 7'],
  'page, soft': ['fetch 200 /berths/7/', 'Berth 7', 'notes kept', 'focus main'],
  'missing record, no scripts': [404, 'No such berth'],
  'missing record, direct': [404, 'No such berth'],
  'missing record, soft': ['fetch 404 /berths/99/', 'No such berth', 'notes kept', 'focus main'],
  'failed page, no scripts': [500, berths],
  'failed page, direct': [500, berths],
  'failed page, soft': ['fetch 500 /berths/12/', berths, 'notes kept', 'focus main'],
  'failed layout, no scripts': [500, office],
  'failed layout, direct': [500, office],
  'failed layout, soft': ['fetch 500 /yard/', office, 'notes kept', 'focus main'],
  'unknown address, no scripts': [404, 'Nothing here'],
  'unknown address, direct': [404, 'Nothing here'],
  'unknown address, soft': ['fetch 404 /nowhere/', 'Nothing here', 'notes kept', 'focus main'],
  'retry, failed visit': [berths, 'filter lost'],
  'retry, still broken': [berths],
  'retry, repaired': ['Berth 12', 'notes kept', 'filter lost', 'history 0', 'fetch 500 /berths/12/, fetch 500 /berths/12/, fetch 200 /berths/12/'],
  'leave a failed page': ['Berth 7', berths, 'Berth 7'],
  'back after a repair': ['Berth 12', 'notes kept', 'fetch 200 /berths/12/'],
  'link after a repair': ['Berth 7', 'Berth 12'],
  // This stream has no heading of its own. A region cannot replace the page around it.
  'stream, no scripts': ['document 200 /tides/', 'Waiting for the tide', 'High water at 06:40'],
  'stream, direct': ['document 200 /tides/', 'Waiting for the tide', 'High water at 06:40'],
  'stream, soft': ['fetch 200 /tides/', 'Waiting for the tide', 'High water at 06:40', 'notes kept'],
  'stream fails, no scripts': ['document 200 /tides/', 'Waiting for the tide', 'No tide report'],
  'stream fails, direct': ['document 200 /tides/', 'Waiting for the tide', 'No tide report'],
  'stream fails, soft': ['fetch 200 /tides/', 'Waiting for the tide', 'No tide report', 'notes kept'],
  // The record is checked before the stream starts.
  'stream finds no record, no scripts': ['document 404 /tides/late/', 'Nothing here', 'Nothing here'],
  'stream finds no record, direct': ['document 404 /tides/late/', 'Nothing here', 'Nothing here'],
  'saved page after an error': ['500 no mark The harbour office is closed', '500 no mark The harbour office is closed', '200 no mark List a', '200 HIT List a'],
  'saved page during an error': ['200 HIT List a'],
  'record added after a 404': ['404 no mark Nothing here', '404 no mark Nothing here', '200 no mark List new'],
  // The root layout is gone, so the status text is all that is left.
  'failed root layout, no scripts': [500, 'Internal Server Error'],
  'failed root layout, direct': [500, 'Internal Server Error'],
  'failed root layout, soft': ['fetch 500 /berths/7/, document 500 /berths/7/', 'Internal Server Error', 'notes lost'],
};

const reset = berths + ' | Reset only';
const next = {
  'page, no scripts': [200, 'Berth 7'],
  'page, direct': [200, 'Berth 7'],
  'page, soft': ['fetch 200 /berths/7/', 'Berth 7', 'notes kept', 'focus a'],
  // A page that fails before its first byte needs scripts to show its boundary.
  'missing record, no scripts': [404, 'blank'],
  'missing record, direct': [404, 'No such berth'],
  'missing record, soft': ['fetch 200 /berths/99/', 'No such berth', 'notes kept', 'focus a'],
  'failed page, no scripts': [500, 'blank'],
  'failed page, direct': [500, reset],
  'failed page, soft': ['fetch 200 /berths/12/', reset, 'notes kept', 'focus a'],
  'failed layout, no scripts': [500, 'blank'],
  'failed layout, direct': [500, office],
  'failed layout, soft': ['fetch 200 /yard/', office, 'notes kept', 'focus a'],
  'unknown address, no scripts': [404, 'Nothing here'],
  'unknown address, direct': [404, 'Nothing here'],
  // No route matches, so the router loads the document.
  'unknown address, soft': ['fetch 404 /nowhere/, document 404 /nowhere/', 'Nothing here', 'notes lost', 'focus body'],
  'retry, failed visit': [reset, 'filter kept'],
  'retry, still broken': [reset],
  'retry, reset without a new request': [reset],
  'retry, repaired': ['Berth 12', 'notes kept', 'filter kept', 'history 0', 'fetch 200 /berths/12/, fetch 200 /berths/12/, fetch 200 /berths/12/'],
  'leave a failed page': ['Berth 7', reset, 'Berth 7'],
  // Back shows the result that the browser kept, without a request.
  'back after a repair': [reset, 'notes kept', ''],
  'link after a repair': ['Berth 7', 'Berth 12'],
  'stream, no scripts': ['document 200 /tides/', wait, wait],
  'stream, direct': ['document 200 /tides/', wait, 'Tides | High water at 06:40'],
  'stream, soft': ['fetch 200 /tides/', wait, 'Tides | High water at 06:40', 'notes kept'],
  'stream fails, no scripts': ['document 200 /tides/', wait, wait],
  'stream fails, direct': ['document 200 /tides/', wait, 'No tide report | Try again'],
  'stream fails, soft': ['fetch 200 /tides/', wait, 'No tide report | Try again', 'notes kept'],
  'stream finds no record, no scripts': ['document 200 /tides/late/', wait, wait, 'robots noindex'],
  'stream finds no record, direct': ['document 200 /tides/late/', wait, 'Nothing here', 'robots noindex'],
  // The heading of an error page comes from its script data.
  'saved page after an error': ['500 no mark no heading', '500 no mark no heading', '200 MISS List a', '200 HIT List a'],
  'saved page during an error': ['200 HIT List a'],
  'record added after a 404': ['404 MISS no heading', '404 HIT no heading', '404 HIT no heading'],
  'failed root layout, no scripts': [500, 'blank'],
  'failed root layout, direct': [500, 'The mooring book is closed'],
  // The open page keeps its root layout and does not ask for it again.
  'failed root layout, soft': ['fetch 200 /berths/7/', 'Berth 7', 'notes kept'],
};

export const expected = { redweft, next };
