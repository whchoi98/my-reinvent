output "chat_table" {
  description = "DynamoDB table of the AI assistant (limits, spend, cached answers)"
  value       = aws_dynamodb_table.chat.name
}

output "web_role_name" {
  description = "IAM role of the web pods"
  value       = aws_iam_role.web.name
}

output "chat_hash_secret" {
  description = "Secret for hashing visitor addresses"
  value       = random_password.hash.result
  sensitive   = true
}
