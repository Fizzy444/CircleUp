output "postgres_endpoint" {
  value = aws_db_instance.postgres.endpoint
}

output "redis_endpoint" {
  value = aws_elasticache_cluster.redis.cache_nodes[0].address
}

output "media_bucket" {
  value = aws_s3_bucket.media.bucket
}

output "ecs_cluster_name" {
  value = aws_ecs_cluster.main.name
}
