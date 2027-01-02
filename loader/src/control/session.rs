use std::time::{Duration, Instant};

pub const LIFETIME: Duration = Duration::from_secs(15 * 60);

pub struct Session {
    pub status: &'static str,
    pub generation: u64,
    until: Option<Instant>,
    pub confirm: bool,
}

impl Session {
    pub const fn new() -> Self {
        Self { status: "off", generation: 0, until: None, confirm: true }
    }

    pub fn stop(&mut self, status: &'static str) {
        self.generation = self.generation.wrapping_add(1);
        self.status = status;
        self.until = None;
        self.confirm = true;
    }

    pub fn approve(&mut self, generation: u64, now: Instant) -> bool {
        if self.status != "asking" || generation != self.generation { return false; }
        self.status = "ready";
        self.until = Some(now + LIFETIME);
        true
    }

    pub fn permitted(&self, generation: u64, now: Instant) -> bool {
        self.generation == generation && self.status == "ready"
            && self.until.is_some_and(|end| now < end)
    }

    pub fn remaining(&self, now: Instant) -> u64 {
        self.until.map_or(0, |end| end.saturating_duration_since(now).as_millis().div_ceil(1000) as u64)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fresh_consent_and_expiry() {
        let now = Instant::now();
        let mut s = Session::new();
        assert!(!s.permitted(0, now));
        assert!(!s.approve(0, now));
        s.status = "asking";
        assert!(s.approve(0, now));
        assert!(s.permitted(0, now));
        assert_eq!(s.remaining(now), 900);
        assert_eq!(s.remaining(now + LIFETIME), 0);
        assert!(!s.permitted(0, now + LIFETIME));
    }
    #[test]
    fn stop_invalidates_queued_commands_and_old_dialogs() {
        let now = Instant::now();
        let mut s = Session::new();
        s.status = "asking";
        s.confirm = false;
        s.stop("stopped");
        s.status = "asking";
        assert!(s.confirm);
        assert!(!s.approve(0, now));
        assert!(s.approve(1, now));
        assert!(!s.permitted(0, now));
        assert!(s.permitted(1, now));
    }
}
