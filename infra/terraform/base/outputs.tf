output "repository_url" {
  description = "ECR repository of the web image"
  value       = aws_ecr_repository.web.repository_url
}

output "content_bucket" {
  description = "Bucket that holds raw/, work/ and public/"
  value       = aws_s3_bucket.content.bucket
}

output "alb_security_group_id" {
  value = aws_security_group.alb.id
}

output "alb_security_group_name" {
  value = aws_security_group.alb.name
}
