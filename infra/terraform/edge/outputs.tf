output "site_domain" {
  description = "Public address of the site"
  value       = aws_cloudfront_distribution.site.domain_name
}

output "distribution_id" {
  value = aws_cloudfront_distribution.site.id
}
