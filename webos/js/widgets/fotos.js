/* Fotos familiares: the user's photos from the NAS, full screen and full resolution (media layer, not the LED grid),
 * crossfading every `seconds_per_photo`. JPEG EXIF orientation is applied by the app (Chromium 38 ignores it). */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  E.widgets = E.widgets || {};

  var widget = {
    id: 'fotos',
    run: async function (ctx) {
      var K = E.nasMedia, N = E.nas, X = E.exif, cfg = ctx.cfg, media = ctx.media;
      if (!media) { await K.noMediaLayer(ctx); return; }
      var src = await K.loadList(ctx, 'photo');
      if (!src) return;
      var start = ctx.activeMs(), fails = 0, holdMs = (cfg.seconds_per_photo || 8) * 1000;
      ctx.fb.clear(0); ctx.present();
      try {
        while (!K.visitOver(ctx, start)) {
          var rel = N.order(src.list, cfg.order, ctx.rng, src.mem), url = N.joinUrl(src.base, rel);
          try {
            var rot = N.isJpeg(rel) && !media.autoOrients ? await ctx.abortable(X.fetchRotation(url)) : 0;
            media.show();
            await ctx.abortable(media.showImage(url, rot));
            fails = 0;
          } catch (e) {
            if (K.isAbort(e)) throw e;
            if (++fails >= K.MAX_FAILS) { media.hide(); await K.message(ctx, 'No se pudieron mostrar', 'las fotos de ' + K.folderText(src.folder), 6); return; }
            continue;
          }
          await ctx.sleep(holdMs); // frozen while the banner is paused: the photo just stays
        }
      } finally { media.hide(); }
    }
  };
  E.widgets.fotos = widget;
  if (typeof module !== 'undefined' && module.exports) module.exports = widget;
})(typeof window !== 'undefined' ? window : global);
