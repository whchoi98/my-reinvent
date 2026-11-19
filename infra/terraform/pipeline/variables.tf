variable "region" {
  description = "Region of the cluster, the content bucket and the model"
  type        = string
  default     = "ap-northeast-2"
}

variable "project" {
  description = "Prefix of every resource name"
  type        = string
  default     = "my-reinvent"
}

variable "cluster_name" {
  description = "EKS cluster the refresh job runs on"
  type        = string
  default     = "ow-on-gpu"
}

variable "namespace" {
  description = "Namespace of the refresh job"
  type        = string
  default     = "reinvent"
}

variable "service_account" {
  description = "Service account of the refresh job"
  type        = string
  default     = "pipeline"
}
