variable "region" {
  description = "Region of the cluster and the content bucket"
  type        = string
  default     = "ap-northeast-2"
}

variable "project" {
  description = "Prefix of every resource name"
  type        = string
  default     = "my-reinvent"
}

variable "cluster_name" {
  description = "EKS cluster the site runs on"
  type        = string
  default     = "ow-on-gpu"
}

variable "vpc_name" {
  description = "Name tag of the VPC that holds the cluster"
  type        = string
  default     = "eks-vpc"
}

variable "ingress_stack" {
  description = "<namespace>/<ingress name> of the web Ingress; the load balancer controller tags the ALB with it"
  type        = string
  default     = "reinvent/web"
}

variable "waf_rate_limit" {
  description = "Requests one IP address may send in five minutes. High on purpose: conference visitors share addresses"
  type        = number
  default     = 10000
}

variable "log_retention_days" {
  description = "Days the CloudFront request logs are kept"
  type        = number
  default     = 90
}

variable "waf_chat_rate_limit" {
  description = "Requests one IP address may send to /api/chat in five minutes"
  type        = number
  default     = 100
}
