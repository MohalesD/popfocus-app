//! The tickets beside the small bucket: what you were on just before this, most
//! recent first. Works on any "ticket" the caller has, so it is tested here.

/// How many to remember. One is usually running and an archived client can drop out, so keep a few spare.
pub const KEEP: usize = 8;
/// How many the small bucket has room for.
pub const SHOW: usize = 3;

/// Put `new` first. The same ticket never sits in the list twice.
pub fn remember<T>(list: &mut Vec<T>, new: T, same: impl Fn(&T, &T) -> bool) {
    list.retain(|t| !same(t, &new));
    list.insert(0, new);
    list.truncate(KEEP);
}

/// What to offer: recent ones first, then the quick switches to fill the room.
/// `ok` leaves out the one that's running and anything archived.
pub fn offer<'a, T>(recent: &'a [T], quick: impl Iterator<Item = &'a T>, ok: impl Fn(&T) -> bool, same: impl Fn(&T, &T) -> bool) -> Vec<&'a T> {
    let mut out: Vec<&T> = Vec::new();
    for t in recent.iter().chain(quick) {
        if out.len() == SHOW {
            break;
        }
        if ok(t) && !out.iter().any(|o| same(o, t)) {
            out.push(t);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    fn same(a: &&str, b: &&str) -> bool {
        a == b
    }

    #[test]
    fn newest_first_and_never_twice() {
        let mut l = vec![];
        for t in ["a", "b", "a", "c", "a"] {
            remember(&mut l, t, same);
        }
        assert_eq!(l, ["a", "c", "b"]);
        for t in ["1", "2", "3", "4", "5", "6", "7", "8", "9"] {
            remember(&mut l, t, same);
        }
        assert_eq!((l.len(), l[0]), (KEEP, "9"));
    }

    #[test]
    fn back_and_forth_offers_the_other_one_first() {
        let l = ["b", "a", "c", "d", "e"];
        assert_eq!(offer(&l, [].iter(), |t| *t != "b", same), [&"a", &"c", &"d"]);
    }

    #[test]
    fn a_new_user_gets_their_quick_switches() {
        let quick = ["x", "a", "y", "z"];
        assert_eq!(offer(&["a"], quick.iter(), |t| *t != "a", same), [&"x", &"y", &"z"]);
        assert_eq!(offer(&["b", "a"], quick.iter(), |t| *t != "b", same), [&"a", &"x", &"y"]);
        assert!(offer(&["a"], [].iter(), |t| *t != "a", same).is_empty());
    }
}
