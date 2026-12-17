//! The state programs print for their terminal, as the code `ESC ] 7501 ; … ESC \`.
//!
//! This only finds the codes in a run's output. What a state means is the webview's business.

const ESC: u8 = 0x1b;
const BEL: u8 = 0x07;

/// What a program sends to ask whether the terminal reads its state. The terminal says yes
/// by sending the same bytes back.
pub const ANSWER: &[u8] = b"\x1b]7501;?\x1b\\";

/// A longer code is no state, and is dropped, so a stray `ESC ]` can't make a run's
/// whole output pile up here. A state's message can hold a whole command.
const MAX_CODE: usize = 64 * 1024;

#[derive(Debug, PartialEq)]
pub enum Code {
    /// The program asks whether the terminal reads its state.
    Question,
    /// What's between `7501;` and the end: `state=working:app=…`.
    State(String),
}

#[derive(Default)]
enum Reading {
    #[default]
    Outside,
    /// After `ESC`, where `]` begins a command.
    Escape,
    /// In an operating system command, with what it holds so far.
    Command(Vec<u8>),
    /// In one, after an `ESC` that `\` ends it with.
    CommandEscape(Vec<u8>),
}

/// Reads a run's output a chunk at a time, since a code can begin in one chunk and end in another.
#[derive(Default)]
pub struct StateCodes {
    reading: Reading,
}

impl StateCodes {
    /// The codes that end in these bytes. One can begin in an earlier read.
    pub fn read(&mut self, bytes: &[u8]) -> Vec<Code> {
        let mut codes = Vec::new();
        for &byte in bytes {
            self.reading = match (std::mem::take(&mut self.reading), byte) {
                (Reading::Command(content), BEL) | (Reading::CommandEscape(content), b'\\') => {
                    codes.extend(code_in(&content));
                    Reading::Outside
                }
                (Reading::Command(content), ESC) => Reading::CommandEscape(content),
                (Reading::Command(mut content), _) => {
                    content.push(byte);
                    if content.len() > MAX_CODE {
                        Reading::Outside
                    } else {
                        Reading::Command(content)
                    }
                }
                (_, ESC) => Reading::Escape,
                (Reading::Escape | Reading::CommandEscape(_), b']') => Reading::Command(Vec::new()),
                _ => Reading::Outside,
            };
        }
        codes
    }
}

/// The code a command holds, if it's ours. Titles and colors are other commands.
fn code_in(content: &[u8]) -> Option<Code> {
    let body = content.strip_prefix(b"7501;")?;
    if body == b"?" {
        return Some(Code::Question);
    }
    Some(Code::State(String::from_utf8_lossy(body).into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(text: &str) -> Code {
        Code::State(text.into())
    }

    #[test]
    fn reads_a_state_that_ends_in_a_string_terminator() {
        let codes = StateCodes::default().read(b"\x1b]7501;state=working:app=x\x1b\\");
        assert_eq!(codes, [state("state=working:app=x")]);
    }

    #[test]
    fn reads_a_state_that_ends_in_bel() {
        let codes = StateCodes::default().read(b"\x1b]7501;state=done:app=x\x07");
        assert_eq!(codes, [state("state=done:app=x")]);
    }

    #[test]
    fn reads_a_state_split_at_every_byte() {
        let output = b"hi\x1b]7501;state=working:app=x\x1b\\ho";
        for at in 0..=output.len() {
            let mut reader = StateCodes::default();
            let mut codes = reader.read(&output[..at]);
            codes.extend(reader.read(&output[at..]));
            assert_eq!(codes, [state("state=working:app=x")], "split at {at}");
        }
    }

    #[test]
    fn reads_the_question() {
        assert_eq!(StateCodes::default().read(ANSWER), [Code::Question]);
    }

    #[test]
    fn ignores_other_commands_and_text() {
        let output =
            b"plain \x1b]0;hi\x07 \x1b[31mred\x1b[0m \x1b]11;rgb:00/00/00\x1b\\ \x1b]7500;x\x07";
        assert_eq!(StateCodes::default().read(output), []);
    }

    #[test]
    fn reads_a_state_with_a_long_message() {
        let code = format!("state=blocked:msg={}", "a".repeat(5000));
        let output = format!("\x1b]7501;{code}\x1b\\");
        assert_eq!(
            StateCodes::default().read(output.as_bytes()),
            [state(&code)]
        );
    }

    #[test]
    fn drops_a_code_that_never_ends_and_reads_the_next() {
        let mut reader = StateCodes::default();
        let mut output = b"\x1b]7501;".to_vec();
        output.extend(vec![b'a'; MAX_CODE]);
        output.extend(b"\x1b]7501;state=done\x1b\\");
        assert_eq!(reader.read(&output), [state("state=done")]);
    }

    #[test]
    fn reads_a_code_right_after_a_cut_off_one() {
        let cut_off_title = b"\x1b]0;cut\x1b]7501;state=done\x1b\\";
        assert_eq!(
            StateCodes::default().read(cut_off_title),
            [state("state=done")]
        );

        let cut_off_state = b"\x1b]7501;state=wor\x1b]7501;?\x1b\\";
        assert_eq!(StateCodes::default().read(cut_off_state), [Code::Question]);
    }
}
