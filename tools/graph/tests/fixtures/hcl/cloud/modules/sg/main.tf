variable "vpc_id" {
  type = string
}

resource "aws_security_group" "this" {
  vpc_id = var.vpc_id
}

output "id" {
  value = aws_security_group.this.id
}
