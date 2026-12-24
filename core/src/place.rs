//! Where the tub may sit. It never hangs off the screen or behind the taskbar,
//! it grows out of the spot where the small one sits, and the panel opens on
//! whichever side has room, sliding up or down until all of it shows.
//!
//! Sizes here are in CSS pixels, from the corner of the page's own drawing
//! ("origin"). They match the layout numbers at the top of `src/main.ts`.

use crate::popup::Rect;

/// Left, top, right, bottom of what is drawn.
const SMALL: [f64; 4] = [8.0, 12.0, 104.0, 124.0];
const TUB: [f64; 4] = [47.0, 122.0, 223.0, 322.0];
/// The tub with its tickets fanned out, and a little air for the popcorn.
const AROUND: [f64; 4] = [0.0, 0.0, 270.0, 330.0];
const TICKETS_TOP: f64 = 16.0;
const PANEL_W: f64 = 300.0;
const PANEL_H: f64 = 484.0;
const PANEL_X: f64 = 278.0;
/// The same distance from the tub, on its other side.
const PANEL_X_LEFT: f64 = TUB[0] + TUB[2] - PANEL_X - PANEL_W;
const EDGE: f64 = 6.0;

/// The big tub's window, and where the page draws inside it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Big {
    pub origin: (i32, i32),
    pub win: Rect,
    /// The panel: x, y and height, from the origin.
    pub panel: (f64, f64, f64),
}

/// The screen a spot belongs to: the one it's on, else the nearest.
pub fn screen_at(screens: &[Rect], x: i32, y: i32) -> Option<usize> {
    let away = |r: &Rect| {
        let dx = i64::from((r.x - x).max(x - (r.x + r.w - 1)).max(0));
        let dy = i64::from((r.y - y).max(y - (r.y + r.h - 1)).max(0));
        dx * dx + dy * dy
    };
    (0..screens.len()).min_by_key(|&i| away(&screens[i]))
}

fn px(v: f64, k: f64) -> i32 {
    (v * k).round() as i32
}

/// The middle of the tub, to tell which screen it's on.
pub fn middle(origin: (i32, i32), big: bool, k: f64) -> (i32, i32) {
    let b = if big { TUB } else { SMALL };
    (origin.0 + px((b[0] + b[2]) / 2.0, k), origin.1 + px((b[1] + b[3]) / 2.0, k))
}

/// The foot of the tub stays put when it changes size.
pub fn grow(small: (i32, i32), k: f64) -> (i32, i32) {
    let (dx, dy) = foot_gap();
    (small.0 - px(dx, k), small.1 - px(dy, k))
}

pub fn shrink(big: (i32, i32), k: f64) -> (i32, i32) {
    let (dx, dy) = foot_gap();
    (big.0 + px(dx, k), big.1 + px(dy, k))
}

fn foot_gap() -> (f64, f64) {
    ((TUB[0] + TUB[2] - SMALL[0] - SMALL[2]) / 2.0, TUB[3] - SMALL[3])
}

fn inside(v: i32, lo: i32, hi: i32) -> i32 {
    v.min(hi).max(lo)
}

/// The nearest spot where all of the small tub shows. `work` is the screen without the taskbar.
pub fn small(work: Rect, k: f64, o: (i32, i32)) -> (i32, i32) {
    (
        inside(o.0, work.x - px(SMALL[0], k), work.x + work.w - px(SMALL[2], k)),
        inside(o.1, work.y - px(SMALL[1], k), work.y + work.h - px(SMALL[3], k)),
    )
}

/// The nearest spot where all of the big tub shows, with the room for its panel
/// already in the window, so opening the panel moves nothing. Only a screen too
/// narrow for a panel on either side moves the tub, and only while it's `open`.
pub fn big(work: Rect, k: f64, o: (i32, i32), open: bool) -> Big {
    let mut x = inside(o.0, work.x - px(TUB[0], k), work.x + work.w - px(TUB[2], k));
    let y = inside(o.1, work.y - px(TICKETS_TOP, k), work.y + work.h - px(TUB[3], k));
    let right_need = px(PANEL_X + PANEL_W + EDGE, k);
    let right = x + right_need <= work.x + work.w;
    let left = x + px(PANEL_X_LEFT - EDGE, k) >= work.x;
    let fits = right || left;
    if !fits && open {
        x = (work.x + work.w - right_need).max(work.x - px(TUB[0], k));
    }
    let on_left = left && !right;
    let ph = PANEL_H.min(f64::from(work.h) / k - 2.0 * EDGE).floor();
    let top = f64::from(work.y - y) / k + EDGE;
    let bottom = f64::from(work.y + work.h - y) / k - EDGE - ph;
    let py = 8f64.min(bottom).max(top).round();
    let pxx = if on_left { PANEL_X_LEFT } else { PANEL_X };

    let mut a = AROUND;
    if fits || open {
        a = [a[0].min(pxx - EDGE), a[1].min(py - EDGE), a[2].max(pxx + PANEL_W + EDGE), a[3].max(py + ph + EDGE)];
    }
    let l = (x + px(a[0], k)).max(work.x);
    let t = (y + px(a[1], k)).max(work.y);
    let r = (x + px(a[2], k)).min(work.x + work.w);
    let b = (y + px(a[3], k)).min(work.y + work.h);
    Big { origin: (x, y), win: Rect { x: l, y: t, w: r - l, h: b - t }, panel: (pxx, py, ph) }
}

#[cfg(test)]
mod tests {
    use super::*;
    const WORK: Rect = Rect { x: 0, y: 0, w: 1920, h: 1032 };

    fn on(work: Rect, k: f64, o: (i32, i32), b: [f64; 4]) -> bool {
        // One pixel of slack for rounding at 125% and 150%.
        o.0 + px(b[0], k) >= work.x - 1 && o.1 + px(b[1], k) >= work.y - 1 && o.0 + px(b[2], k) <= work.x + work.w + 1 && o.1 + px(b[3], k) <= work.y + work.h + 1
    }

    #[test]
    fn everything_shows_from_every_spot_on_every_screen() {
        for (work, k) in [
            (WORK, 1.0),
            (Rect { x: -2560, y: -300, w: 2560, h: 1392 }, 1.25),
            (Rect { x: 1920, y: 40, w: 1366, h: 728 }, 1.25),
            (Rect { x: 0, y: 48, w: 3840, h: 2112 }, 2.0),
            (Rect { x: 0, y: 0, w: 1080, h: 1872 }, 1.5),
            (Rect { x: 60, y: 0, w: 1220, h: 720 }, 1.5),
        ] {
            for fx in -2..=12 {
                for fy in -2..=12 {
                    let o = (work.x + work.w * fx / 10, work.y + work.h * fy / 10);
                    let s = small(work, k, o);
                    assert!(on(work, k, s, SMALL), "small {o:?} on {work:?}");
                    assert_eq!(small(work, k, s), s);
                    for open in [false, true] {
                        let g = big(work, k, grow(s, k), open);
                        assert!(on(work, k, g.origin, TUB), "tub {o:?} on {work:?}");
                        assert_eq!(big(work, k, g.origin, open), g, "it settles in one go");
                        let w = g.win;
                        assert!(w.x >= work.x && w.y >= work.y && w.x + w.w <= work.x + work.w && w.y + w.h <= work.y + work.h);
                        if open {
                            let (x, y, h) = g.panel;
                            let p = [x, y, x + PANEL_W, y + h];
                            assert!(on(work, k, g.origin, p), "panel {o:?} on {work:?} x{k}: {g:?}");
                            assert!(on(w, k, g.origin, p), "the window holds the panel");
                            assert!(x >= TUB[2] || x + PANEL_W <= TUB[0], "the panel never covers the tub");
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn opening_the_panel_moves_nothing() {
        for o in [(-47, 710), (1700, 710), (800, 300), (0, -16)] {
            assert_eq!(big(WORK, 1.0, o, false), big(WORK, 1.0, o, true));
        }
    }

    #[test]
    fn the_corner_mo_keeps_it_in() {
        // Small, bottom left, just above the taskbar. It opens right there, whole, with the panel lifted to fit.
        let g = big(WORK, 1.0, grow((38, 900), 1.0), true);
        assert_eq!(g.origin, (-41, 702));
        assert_eq!(g.panel.0, PANEL_X);
        assert_eq!(g.origin.1 as f64 + g.panel.1 + g.panel.2, 1026.0);
    }

    #[test]
    fn the_panel_picks_the_side_with_room() {
        assert_eq!(big(WORK, 1.0, (100, 300), true).panel.0, PANEL_X);
        let g = big(WORK, 1.0, (1690, 300), true);
        assert_eq!((g.origin.0, g.panel.0), (1690, PANEL_X_LEFT));
    }

    #[test]
    fn it_goes_back_where_it_was() {
        assert_eq!(shrink(grow((500, 500), 1.25), 1.25), (500, 500));
    }

    #[test]
    fn a_spot_on_no_screen_goes_to_the_nearest() {
        let two = [WORK, Rect { x: 1920, y: 0, w: 1280, h: 1024 }];
        assert_eq!(screen_at(&two, 2000, 50), Some(1));
        assert_eq!(screen_at(&two, 5000, 50), Some(1));
        assert_eq!(screen_at(&two, -50, 2000), Some(0));
        assert_eq!(screen_at(&[], 0, 0), None);
    }
}
