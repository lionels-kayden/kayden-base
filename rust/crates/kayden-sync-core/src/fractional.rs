use std::cmp::Ordering;

/// Lexicographical Base-62 alphabet ordered identically to ASCII byte order.
const ALPHABET: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE: u16 = 62;

fn char_index(ch: u8) -> u16 {
    ALPHABET
        .iter()
        .position(|&c| c == ch)
        .map(|i| i as u16)
        .unwrap_or(0)
}

/// Generate a fractional index string strictly between `prev` and `next`
/// (`prev < result < next` under standard byte/lexicographical comparison).
/// Used for Kanban card and list ordering so concurrent offline drags never collide.
pub fn between(prev: Option<&str>, next: Option<&str>) -> String {
    let a = prev.unwrap_or("").as_bytes();
    let b = next.unwrap_or("").as_bytes();

    let mut result = Vec::new();
    let mut i = 0;

    loop {
        let digit_a = if i < a.len() { char_index(a[i]) } else { 0 };
        let digit_b = if next.is_some() && i < b.len() {
            char_index(b[i])
        } else {
            BASE
        };

        if digit_a + 1 < digit_b {
            let mid = (digit_a + digit_b) / 2;
            result.push(ALPHABET[mid as usize]);
            break;
        }

        if digit_a == digit_b {
            result.push(ALPHABET[digit_a as usize]);
            i += 1;
            continue;
        }

        // digit_a + 1 == digit_b: emit digit_a and keep bisecting the suffix against BASE
        result.push(ALPHABET[digit_a as usize]);
        let mut j = i + 1;
        loop {
            let sub_a = if j < a.len() { char_index(a[j]) } else { 0 };
            if sub_a + 1 < BASE {
                let mid = (sub_a + BASE) / 2;
                result.push(ALPHABET[mid as usize]);
                return String::from_utf8(result).expect("ASCII alphabet");
            }
            result.push(ALPHABET[sub_a as usize]);
            j += 1;
        }
    }

    String::from_utf8(result).expect("ASCII alphabet")
}

/// Deterministic comparator for Kanban cards/lists when two devices drag offline.
pub fn compare_positions(
    pos_a: &str,
    hlc_a: &str,
    id_a: &str,
    pos_b: &str,
    hlc_b: &str,
    id_b: &str,
) -> Ordering {
    pos_a
        .cmp(pos_b)
        .then_with(|| hlc_a.cmp(hlc_b))
        .then_with(|| id_a.cmp(id_b))
}
