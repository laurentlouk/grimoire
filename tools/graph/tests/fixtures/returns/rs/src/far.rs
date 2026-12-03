pub async fn purge_far(hs: &Handles) {
    hs.purger()
        .purge(3)
        .await;
}

pub fn settle(ok: bool) -> Result<u32, String> {
    if ok { Ok(1) } else { Err("no".to_string()) }
}
