variable "vpc_id" {
  type = string
}

module "sg" {
  source = "../sg"
  vpc_id = var.vpc_id
}

resource "aws_eks_cluster" "this" {
  name = "acme"
  vpc_config {
    security_group_ids = [module.sg.id]
  }
}

resource "aws_iam_policy" "nodes" {
  policy = <<EOT
{"Resource": "${var.vpc_id}", "Note": "var.nope is text"}
EOT
}
