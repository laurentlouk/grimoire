use crate::derive::Member;

pub trait IntoApiErr<T> {
    fn into_api_err(self) -> Result<T, String>;
}

// A trait the repository implements for the `Result` the typing looks through: its method hands back
// what the `Result` held.
impl<T> IntoApiErr<T> for Result<T, std::io::Error> {
    fn into_api_err(self) -> Result<T, String> {
        self.map_err(|e| e.to_string())
    }
}

pub struct Members {}

impl Members {
    pub async fn get_member(&self, _id: u32) -> Result<Option<Member>, std::io::Error> {
        Ok(None)
    }
}

pub struct Stores {
    pub members: Members,
}

pub struct Hall {
    pub stores: Stores,
}

pub struct Portal {}

impl Portal {
    pub fn app(&self) -> Result<&Hall, String> {
        todo!()
    }
}

// Five steps from `portal` to the member: a method, two fields, a method, then the trait's.
pub async fn clear_member_photo(portal: &Portal, id: u32) -> Result<(), String> {
    let member = portal.app()?.stores.members.get_member(id).await.into_api_err()?;
    let Some(mut member) = member else {
        return Ok(());
    };
    member.set_photo(None);
    Ok(())
}

// `map_err` and `ok_or_else` keep what the `Result` or the `Option` holds.
pub async fn clear_mapped(portal: &Portal, id: u32) -> Result<(), String> {
    let mut member = portal
        .app()?
        .stores
        .members
        .get_member(id)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| String::from("none"))?;
    member.set_photo(None);
    Ok(())
}
