resource "aws_vpc" "this" {
  cidr_block = var.cidr
  tags = {
    Name = "${var.name}-vpc"
  }
}

data "aws_availability_zones" "all" {}

locals {
  zones = data.aws_availability_zones.all.names
}

resource "aws_subnet" "private" {
  count      = length(local.zones)
  vpc_id     = aws_vpc.this.id
  depends_on = [aws_vpc.this]
}

resource "aws_security_group" "web" {
  vpc_id = aws_vpc.this.id
  dynamic "ingress_rule" {
    for_each = var.ports
    content {
      from_port = ingress_rule.value
    }
  }
}

moved {
  from = aws_vpc.old_name
  to   = aws_vpc.this
}
