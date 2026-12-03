run "plan" {
  command = plan
  assert {
    condition     = aws_vpc.this.cidr_block == var.cidr
    error_message = "the cidr is the variable's"
  }
}
