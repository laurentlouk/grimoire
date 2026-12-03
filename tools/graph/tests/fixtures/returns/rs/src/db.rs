pub struct User {}

impl User {
    pub fn rename(&self) {}
    pub fn load(&self) -> u32 {
        0
    }
}

impl From<u32> for User {
    fn from(_x: u32) -> Self {
        User {}
    }
}

pub struct Account {}

impl Account {
    pub fn rename(&self) {}
}

pub struct Repo {
    pub rows: Vec<u32>,
}

impl Repo {
    pub async fn find(&self, _id: u32) -> Result<Option<User>, String> {
        Ok(None)
    }
    pub fn fresh(&self) -> Self {
        Repo { rows: Vec::new() }
    }
    pub fn count(&self) -> Vec<u32> {
        Vec::new()
    }
}

pub struct Loader {}

impl Loader {
    pub fn load(&self) -> u32 {
        1
    }
}

pub fn make_repo() -> Repo {
    Repo { rows: Vec::new() }
}
