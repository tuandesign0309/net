// Photos taken with the camera. Each one is finished and saved in the background, one after another,
// so the next picture can be taken at once. The untouched photo is kept for this visit, so it can still be edited.
import { Engine, effective } from './engine.js';
import { detectFaces, segment } from './detector.js';

const KEPT = 30, WAITING = 4;

export class Shots {
  /** `save(file)` stores one photo, or is null where only the share sheet can do that. `changed` runs after every step. */
  constructor({ toBlob, save, changed }) { Object.assign(this, { toBlob, save, changed, list: [], last: Promise.resolve() }); }
  get waiting() { return this.list.filter(s => s.state === 'work').length; }
  get full() { return this.waiting >= WAITING; }
  /** Photos that are not in the phone's library yet. */
  get unsaved() { return this.list.filter(s => s.state !== 'saved'); }

  add(canvas, edits, small) {
    const shot = { edits, thumb: small.toDataURL('image/jpeg', 0.8), state: 'work', name: `xinh-lung-linh-${Date.now()}.jpg` };
    this.list.unshift(shot); this.trim(); this.changed();
    this.last = this.last.then(() => this.finish(shot, canvas)).catch(error => { console.error(error); shot.state = 'failed'; shot.error = error?.message ?? ''; }).then(() => { canvas.width = canvas.height = 0; this.changed(); });
    return this.last;
  }
  /** Old ones make room, but only when they are safely in the library. */
  trim() { for (let i = this.list.length - 1; i >= KEPT; i--) if (this.list[i].state === 'saved') this.list.splice(i, 1); }

  async finish(shot, canvas) {
    shot.raw = await this.toBlob(canvas, 0.95);
    // Its own drawing surface, so the camera picture goes on meanwhile.
    const engine = this.engine ??= new Engine(document.createElement('canvas'));
    await engine.setPhoto(canvas, { detect: small => detectFaces(small).catch(error => { console.error(error); return []; }) });
    if (shot.edits.v.bgBlur) engine.setScene(await segment(engine.small));
    const made = engine.largePicture(canvas, effective(shot.edits), [canvas.width, canvas.height], () => {});
    try { shot.file = new File([await this.toBlob(made, 0.95)], shot.name, { type: 'image/jpeg' }); } finally { made.width = made.height = 0; }
    await this.store(shot);
  }
  async store(shot) {
    if (!this.save) { shot.state = 'ready'; return; }
    await this.save(shot.file); shot.state = 'saved';
  }
  /** Tries the failed ones again. */
  async again() { for (const s of this.list.filter(s => s.state === 'failed' && s.file)) { try { await this.store(s); } catch (error) { console.error(error); s.error = error.message; } } this.changed(); }
}
