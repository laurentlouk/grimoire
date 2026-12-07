from .tasks import send_welcome


def welcome(user_id):
    return send_welcome(user_id)


def resend(send_welcome, user_id):
    return send_welcome(user_id)
