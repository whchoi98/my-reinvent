# Resources that must exist before the workload is applied to the cluster:
# the image repository, the content bucket and the security group of the internal ALB.

data "aws_vpc" "this" {
  tags = { Name = var.vpc_name }
}

data "aws_eks_cluster" "this" {
  name = var.cluster_name
}

resource "aws_ecr_repository" "web" {
  name         = "${var.project}/web"
  force_delete = true

  image_scanning_configuration {
    scan_on_push = true
  }
}

# raw/ and work/ stay private; CloudFront may read public/ only (see ../edge).
resource "aws_s3_bucket" "content" {
  bucket_prefix = "${var.project}-content-"
}

resource "aws_s3_bucket_public_access_block" "content" {
  bucket                  = aws_s3_bucket.content.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Front-end security group of the internal ALB. The Ingress names it in an annotation and the
# AWS Load Balancer Controller finds it by its Name tag. The ingress rule is added in ../edge,
# once CloudFront has created its VPC-origin security group.
resource "aws_security_group" "alb" {
  name        = "${var.project}-web-alb"
  description = "Internal ALB of the my-reinvent site: only the CloudFront VPC origin may reach it"
  vpc_id      = data.aws_vpc.this.id
  tags        = { Name = "${var.project}-web-alb" }

  egress {
    description     = "To the web pods"
    from_port       = var.web_port
    to_port         = var.web_port
    protocol        = "tcp"
    security_groups = [data.aws_eks_cluster.this.vpc_config[0].cluster_security_group_id]
  }
}
