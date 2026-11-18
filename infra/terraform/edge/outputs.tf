output "site_domain" {
  description = "Public address of the site"
  value       = aws_cloudfront_distribution.site.domain_name
}

output "distribution_id" {
  value = aws_cloudfront_distribution.site.id
}

output "log_bucket" {
  description = "Bucket that holds the CloudFront request logs"
  value       = aws_s3_bucket.logs.id
}
