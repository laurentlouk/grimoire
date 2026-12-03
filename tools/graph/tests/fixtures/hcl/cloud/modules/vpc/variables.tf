variable "name" {
  type = string
}

variable "cidr" {
  type    = string
  default = "10.0.0.0/16" # var.nope in a comment is no reference
}

variable "ports" {
  type = list(number)
  validation {
    condition     = length(var.ports) > 0
    error_message = "at least one port"
  }
}
