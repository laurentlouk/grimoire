class User {
    void rename() {}
}

class Other {
    void rename() {}
}

class Repo {
    User find() {
        return new User();
    }
}

class Svc {
    Repo repo() {
        return new Repo();
    }

    void go() {
        var u = repo().find();
        u.rename();
    }
}
