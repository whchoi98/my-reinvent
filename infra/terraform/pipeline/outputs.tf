output "repository_url" {
  description = "ECR repository of the refresh job image"
  value       = aws_ecr_repository.pipeline.repository_url
}

output "pipeline_role_name" {
  description = "IAM role of the refresh job"
  value       = aws_iam_role.pipeline.name
}

output "pipeline_secret_name" {
  description = "Secret that holds the YouTube key and the catalog access values"
  value       = aws_secretsmanager_secret.pipeline.name
}
