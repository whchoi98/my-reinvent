# What the scheduled refresh job needs: an image repository, one secret for the access values
# (created without a value; k8s/pipeline/install.sh put-secret fills it) and a role for Pod Identity
# that reads and writes only the parts of the content bucket the job touches.
# The only object defined on the shared cluster is the Pod Identity association below.

data "aws_caller_identity" "current" {}

data "aws_partition" "current" {}

data "terraform_remote_state" "base" {
  backend = "local"

  config = {
    path = "${path.module}/../base/terraform.tfstate"
  }
}

locals {
  content_bucket = data.terraform_remote_state.base.outputs.content_bucket
  partition      = data.aws_partition.current.partition
  account_id     = data.aws_caller_identity.current.account_id
  bucket_arn     = "arn:${local.partition}:s3:::${local.content_bucket}"

  # The job refreshes the event year only (REFRESH_YEARS in src/reinvent/config.py).
  refresh_year = 2026
  # Every object the job writes: what `pushes()` in src/reinvent/refresh.py uploads, and the status file.
  # tests/test_pipeline_role.py checks that the two agree.
  job_writes = [
    "raw/whatsnew/${local.refresh_year}.json",
    "raw/catalog/${local.refresh_year}/*",
    "raw/youtube/${local.refresh_year}/*",
    "work/whatsnew/${local.refresh_year}.json",
    "work/insights/${local.refresh_year}/*",
    "work/abstract/${local.refresh_year}/*",
    "work/rejected/insights/${local.refresh_year}/*",
    "public/data/${local.refresh_year}/*",
    "public/data/whatsnew/${local.refresh_year}.json",
    "public/data/whatsnew/${local.refresh_year}/*",
    "public/data/status.json",
  ]
  # The folders the job uploads with deletion.
  job_deletes = [
    "public/data/${local.refresh_year}/*",
    "public/data/whatsnew/${local.refresh_year}/*",
  ]
}

resource "aws_ecr_repository" "pipeline" {
  name                 = "${var.project}/pipeline"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true

  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "pipeline" {
  repository = aws_ecr_repository.pipeline.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the newest 10 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 10
      }
      action = { type = "expire" }
    }]
  })
}

# No secret version here: the value would end up in the Terraform state.
resource "aws_secretsmanager_secret" "pipeline" {
  name                    = "${var.project}/pipeline"
  description             = "YouTube API key and catalog access values of the refresh job"
  recovery_window_in_days = 7
}

resource "aws_iam_role" "pipeline" {
  name        = "${var.project}-pipeline"
  description = "Refresh job of the my-reinvent site (EKS Pod Identity)"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "pods.eks.amazonaws.com" }
      Action    = ["sts:AssumeRole", "sts:TagSession"]
      # Only this service account of this namespace can use the role.
      Condition = {
        StringEquals = {
          "aws:RequestTag/kubernetes-namespace"       = var.namespace
          "aws:RequestTag/kubernetes-service-account" = var.service_account
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "pipeline" {
  name = "refresh"
  role = aws_iam_role.pipeline.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "InvokeSonnet"
        Effect = "Allow"
        Action = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"]
        Resource = [
          "arn:${local.partition}:bedrock:::foundation-model/anthropic.claude-sonnet-5-5*",
          "arn:${local.partition}:bedrock:${var.region}::foundation-model/anthropic.claude-sonnet-5-5*",
          "arn:${local.partition}:bedrock:${var.region}:${local.account_id}:inference-profile/global.anthropic.claude-sonnet-5-5",
        ]
      },
      {
        Sid       = "ListContent"
        Effect    = "Allow"
        Action    = "s3:ListBucket"
        Resource  = local.bucket_arn
        Condition = { StringLike = { "s3:prefix" = ["raw/*", "work/*", "inbox/*", "public/data/*"] } }
      },
      {
        Sid    = "ReadContent"
        Effect = "Allow"
        Action = "s3:GetObject"
        Resource = [
          "${local.bucket_arn}/raw/*",
          "${local.bucket_arn}/work/*",
          "${local.bucket_arn}/inbox/*",
          "${local.bucket_arn}/public/data/*",
        ]
      },
      {
        Sid      = "WriteContent"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:AbortMultipartUpload"]
        Resource = [for path in local.job_writes : "${local.bucket_arn}/${path}"]
      },
      {
        Sid      = "DeleteStale2026Content"
        Effect   = "Allow"
        Action   = "s3:DeleteObject"
        Resource = [for path in local.job_deletes : "${local.bucket_arn}/${path}"]
      },
      {
        Sid      = "ReadPipelineSecret"
        Effect   = "Allow"
        Action   = "secretsmanager:GetSecretValue"
        Resource = aws_secretsmanager_secret.pipeline.arn
      },
    ]
  })
}

resource "aws_eks_pod_identity_association" "pipeline" {
  cluster_name    = var.cluster_name
  namespace       = var.namespace
  service_account = var.service_account
  role_arn        = aws_iam_role.pipeline.arn
}
