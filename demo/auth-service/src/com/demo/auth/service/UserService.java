package com.demo.auth.service;

import com.demo.auth.model.User;
import com.demo.auth.repo.UserRepository;

public class UserService {
    private final UserRepository repo = new UserRepository();

    public User authenticate(String email, String password) {
        User user = repo.findByEmail(email);
        if (user == null || !user.checkPassword(password)) {
            throw new IllegalArgumentException("invalid credentials");
        }
        return user;
    }
}
