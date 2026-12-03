use super::{Bin, Svc};
use std::sync::Arc;

impl Svc {
    pub fn run(&mut self) {
        self.repo.load();
        if let Some(c) = &self.cache {
            c.drop_all();
        }
        self.items.push(1);
    }

    pub fn shared() {
        let s = Arc::new(Bin::new());
        let t = s.clone();
        t.push(2);
    }

    pub fn deep(&self) {
        self.repos.main.load();
    }

    pub fn deep_lines(&self) {
        self
            .repos
            .main
            .load();
    }

    pub fn run_else(&self) {
        let Some(k) = self.cache.as_ref() else {
            return;
        };
        k.drop_all();
    }
}
