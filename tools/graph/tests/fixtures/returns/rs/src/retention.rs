#[derive(Clone, Copy)]
pub enum RetentionClass {
    Ordinary,
    Serious,
}

impl RetentionClass {
    pub fn deadline(self, anchor: i64) -> i64 {
        anchor + self.days()
    }

    pub fn days(self) -> i64 {
        match self {
            RetentionClass::Ordinary => 365,
            RetentionClass::Serious => 1825,
        }
    }
}

// Another `deadline`: a name alone does not say which.
pub struct Ticket {}

impl Ticket {
    pub fn deadline(&self, anchor: i64) -> i64 {
        anchor
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn defaults(f: impl FnOnce()) {
        f()
    }

    #[test]
    fn a_class_counts_its_days_from_the_anchor() {
        defaults(|| {
            assert_eq!(
                RetentionClass::Ordinary.deadline(0),
                365
            );
            assert_eq!(RetentionClass::Serious.deadline(1), 1826);
            let overridden = RetentionClass::Serious.deadline(2);
            assert_eq!(overridden, 1827);
        });
    }
}
