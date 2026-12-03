use super::CommandService;

impl CommandService {
    pub fn grant(&self) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn command_service() -> CommandService {
        CommandService {}
    }

    #[test]
    fn grants() {
        command_service().grant();
    }
}
