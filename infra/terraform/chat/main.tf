# What the AI assistant in the web pods needs: a table for limits, spend and cached answers,
# and a role that lets the pods call Haiku 5.5, read the public content and use that table.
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
}

# One key, three uses: request counts per visitor and window (rate#...), the spend of the day
# (spend#...) and cached answers (answer#...). Every item expires through the expiresAt attribute.
resource "aws_dynamodb_table" "chat" {
  name         = "${var.project}-chat"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"

  attribute {
    name = "pk"
    type = "S"
  }

  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }
}

resource "aws_iam_role" "web" {
  name        = "${var.project}-web"
  description = "Web pods of the my-reinvent site (EKS Pod Identity)"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "pods.eks.amazonaws.com" }
      Action    = ["sts:AssumeRole", "sts:TagSession"]
    }]
  })
}

resource "aws_iam_role_policy" "web" {
  name = "chat"
  role = aws_iam_role.web.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "InvokeHaiku"
        Effect = "Allow"
        Action = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"]
        Resource = [
          "arn:${local.partition}:bedrock:::foundation-model/anthropic.claude-haiku-5-5*",
          "arn:${local.partition}:bedrock:${var.region}::foundation-model/anthropic.claude-haiku-5-5*",
          "arn:${local.partition}:bedrock:${var.region}:${local.account_id}:inference-profile/global.anthropic.claude-haiku-5-5",
        ]
      },
      {
        Sid      = "UseChatTable"
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"]
        Resource = aws_dynamodb_table.chat.arn
      },
      {
        Sid      = "ReadPublicContent"
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "arn:${local.partition}:s3:::${local.content_bucket}/public/*"
      },
      {
        # Without ListBucket, S3 answers 403 for a key that does not exist, and a missing session reads as a denied one.
        Sid       = "ListPublicContent"
        Effect    = "Allow"
        Action    = "s3:ListBucket"
        Resource  = "arn:${local.partition}:s3:::${local.content_bucket}"
        Condition = { StringLike = { "s3:prefix" = "public/*" } }
      },
    ]
  })
}

resource "aws_eks_pod_identity_association" "web" {
  cluster_name    = var.cluster_name
  namespace       = var.namespace
  service_account = var.service_account
  role_arn        = aws_iam_role.web.arn
}

# Secret that the web pods mix into the hash of a visitor's address, so stored ids cannot be
# reversed by trying every address. install.sh hands it to the pods as a Kubernetes Secret.
resource "random_password" "hash" {
  length  = 48
  special = false
}
