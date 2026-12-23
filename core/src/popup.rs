//! Where the break pop-up goes: the bottom right corner of the screen the
//! cursor is on, above the taskbar, and never on top of the bucket.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Rect {
    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }
    pub fn overlaps(&self, o: &Rect) -> bool {
        self.x < o.x + o.w && o.x < self.x + self.w && self.y < o.y + o.h && o.y < self.y + self.h
    }
}

/// `work` is the screen without the taskbar. `bucket` is the main window, if it shows.
pub fn spot(work: Rect, size: (i32, i32), gap: i32, bucket: Option<Rect>) -> (i32, i32) {
    let (w, h) = size;
    let x = (work.x + work.w - w - gap).max(work.x);
    let y = (work.y + work.h - h - gap).max(work.y);
    let Some(b) = bucket else { return (x, y) };
    if !b.overlaps(&Rect { x, y, w, h }) {
        return (x, y);
    }
    // The bucket is in that corner: go beside it, else above it, else the other corner.
    let left = b.x - w - gap;
    if left >= work.x {
        return (left, y);
    }
    let above = b.y - h - gap;
    if above >= work.y {
        return (x, above);
    }
    (work.x + gap, y)
}

#[cfg(test)]
mod tests {
    use super::*;
    const WORK: Rect = Rect { x: 0, y: 0, w: 1920, h: 1040 };
    const SIZE: (i32, i32) = (340, 132);

    #[test]
    fn bottom_right_above_the_taskbar() {
        assert_eq!(spot(WORK, SIZE, 16, None), (1564, 892));
        let far = Rect { x: 100, y: 100, w: 112, h: 132 };
        assert_eq!(spot(WORK, SIZE, 16, Some(far)), (1564, 892));
    }

    #[test]
    fn a_second_screen_to_the_left_has_negative_numbers() {
        let left = Rect { x: -2560, y: -200, w: 2560, h: 1400 };
        assert_eq!(spot(left, SIZE, 16, None), (-356, 1052));
    }

    #[test]
    fn never_covers_the_bucket() {
        for b in [
            Rect { x: 1780, y: 890, w: 112, h: 132 },
            Rect { x: 1320, y: 520, w: 586, h: 500 },
            Rect { x: 1600, y: 700, w: 270, h: 330 },
        ] {
            let (x, y) = spot(WORK, SIZE, 16, Some(b));
            let p = Rect { x, y, w: SIZE.0, h: SIZE.1 };
            assert!(!p.overlaps(&b), "{p:?} covers {b:?}");
            assert!(WORK.contains(x, y) && WORK.contains(x + SIZE.0 - 1, y + SIZE.1 - 1));
        }
    }

    #[test]
    fn a_tiny_screen_still_shows_it() {
        let tiny = Rect { x: 0, y: 0, w: 300, h: 100 };
        assert_eq!(spot(tiny, SIZE, 16, None), (0, 0));
    }
}
