package com.demo.auth.service;

import java.util.Base64;

import com.demo.auth.model.User;

public class TokenService {
    public String issue(User user) {
        String payload = user.getEmail() + ":" + System.currentTimeMillis();
        return Base64.getEncoder().encodeToString(payload.getBytes());
    }
}
