pub type Result<T> = std::result::Result<T, String>;

pub trait IntoGql<T> {
    fn into_gql(self) -> Option<T>;
}

impl<T> IntoGql<T> for Result<T> {
    fn into_gql(self) -> Option<T> {
        self.ok()
    }
}

pub struct Gauge;

impl Gauge {
    pub fn level(&self) -> Result<String> {
        Ok(String::new())
    }
}

pub fn read_gql(g: &Gauge) -> Option<String> {
    g.level().into_gql()
}
