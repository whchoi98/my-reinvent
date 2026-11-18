variable "region" {
  description = "Region of the cluster, the table and the content bucket"
  type        = string
  default     = "ap-northeast-2"
}

variable "project" {
  description = "Prefix of every resource name"
  type        = string
  default     = "my-reinvent"
}

variable "cluster_name" {
  description = "EKS cluster the web pods run on"
  type        = string
  default     = "ow-on-gpu"
}

variable "namespace" {
  description = "Namespace of the web pods"
  type        = string
  default     = "reinvent"
}

variable "service_account" {
  description = "Service account of the web pods"
  type        = string
  default     = "web"
}
