terraform {
  required_version = ">= 1.14.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.73"
    }
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = { Project = var.project }
  }
}

# A web ACL for CloudFront can only be created in us-east-1.
provider "aws" {
  alias  = "virginia"
  region = "us-east-1"

  default_tags {
    tags = { Project = var.project }
  }
}
