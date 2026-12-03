pub trait IntoApi<T> {
    fn into_api(self) -> Option<T>;
}

impl<T> IntoApi<T> for Option<T> {
    fn into_api(self) -> Option<T> {
        self
    }
}

pub struct Meter;

impl Meter {
    pub fn read(&self) -> Option<String> {
        Some(String::new())
    }
}

pub fn read_api(m: &Meter) -> Option<String> {
    m.read().into_api()
}
