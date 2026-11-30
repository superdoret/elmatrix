/* Videos familiares and Navidad en video: the user's clips from the NAS, full screen (media layer). One factory, two
 * registrations. The background music is always stopped while a video plays (webOS 3 has one media pipeline).
 * Sound: 'video' = the clip's own audio, 'mute' = silent clip. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  E.widgets = E.widgets || {};

  var FADE_MS = 600, POLL_MS = 250;

  /* Wait for the clip to end, the per-video limit or the end of the visit; pauses the clip while the banner is paused.
   * Resolves 'ended' | 'error' | 'limit' | 'visit'. Uses ctx.wait (real time) so a pause is noticed at once. */
  async function watch(ctx, media, handle, limitMs, visitStart) {
    var K = E.nasMedia, state = { done: null }, paused = false, began = ctx.activeMs();
    handle.ended.then(function () { state.done = 'ended'; }, function () { state.done = 'error'; });
    for (;;) {
      if (state.done) return state.done;
      if (ctx.isPaused()) { if (!paused) { media.pauseVideo(); paused = true; } }
      else {
        if (paused) { media.resumeVideo(); paused = false; }
        if (ctx.activeMs() - began >= limitMs) return 'limit';
        if (K.visitOver(ctx, visitStart)) return 'visit';
      }
      await ctx.wait(POLL_MS);
    }
  }

  function makeVideoWidget(id) {
    return {
      id: id,
      run: async function (ctx) {
        var K = E.nasMedia, N = E.nas, cfg = ctx.cfg, media = ctx.media, sound = cfg.sound || 'video';
        if (!media) { await K.noMediaLayer(ctx); return; }
        var src = await K.loadList(ctx, 'video');
        if (!src) return;
        var start = ctx.activeMs(), fails = 0, suspended = false;
        var limitMs = cfg.seconds_per_video > 0 ? cfg.seconds_per_video * 1000 : Infinity;
        ctx.fb.clear(0); ctx.present();
        try {
          if (ctx.audio && ctx.audio.suspend) { ctx.audio.suspend(); suspended = true; }
          while (!K.visitOver(ctx, start)) {
            var rel = N.order(src.list, cfg.order, ctx.rng, src.mem), handle;
            try {
              media.show();
              handle = await ctx.abortable(media.playVideo(N.joinUrl(src.base, rel), { muted: sound !== 'video' }));
            } catch (e) {
              if (K.isAbort(e)) throw e;
              if (++fails >= K.MAX_FAILS) break;
              continue;
            }
            var outcome = await watch(ctx, media, handle, limitMs, start);
            if (outcome === 'error') { if (++fails >= K.MAX_FAILS) break; } else fails = 0;
            media.blank(); // short fade to black between clips
            await ctx.sleep(FADE_MS);
            handle.stop();
          }
          if (fails >= K.MAX_FAILS) { media.hide(); await K.message(ctx, 'No se pudieron reproducir', 'los videos de ' + K.folderText(src.folder), 6); }
        } finally {
          media.hide();
          if (suspended) ctx.audio.resume();
        }
      }
    };
  }

  E.widgets.videos = makeVideoWidget('videos');
  E.widgets.navidadvideo = makeVideoWidget('navidadvideo');
  var api = { makeVideoWidget: makeVideoWidget, videos: E.widgets.videos, navidadvideo: E.widgets.navidadvideo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
