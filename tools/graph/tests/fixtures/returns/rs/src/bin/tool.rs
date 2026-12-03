// A binary of the package naming its own library by the package's name.
use returns::derive::Member;

pub fn reset(member: &mut Member) {
    member.set_photo(None);
}

fn main() {}
