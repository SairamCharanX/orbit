terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

resource "aws_db_subnet_group" "main" {
  name       = "demo-db-subnets"
  subnet_ids = var.private_subnet_ids
}

resource "aws_db_instance" "primary" {
  identifier             = "demo-primary"
  engine                 = "postgres"
  instance_class         = "db.t3.medium"
  allocated_storage      = 50
  db_subnet_group_name   = aws_db_subnet_group.main.name
}

resource "aws_elasticache_cluster" "sessions" {
  cluster_id      = "demo-sessions"
  engine          = "redis"
  node_type       = "cache.t3.micro"
  num_cache_nodes = 1
}

resource "aws_s3_bucket" "assets" {
  bucket = "demo-static-assets"
}

resource "aws_sqs_queue" "events" {
  name = "demo-events"
}

resource "aws_lb" "edge" {
  name               = "demo-edge"
  load_balancer_type = "application"
}
