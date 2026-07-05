package com.demo.auth.api;

import com.demo.auth.model.User;
import com.demo.auth.service.TokenService;
import com.demo.auth.service.UserService;

public class AuthController {
    private final UserService users;
    private final TokenService tokens;

    public AuthController(UserService users, TokenService tokens) {
        this.users = users;
        this.tokens = tokens;
    }

    public void start(int port) {
        System.out.println("auth-service on :" + port);
    }

    public String login(String email, String password) {
        User user = users.authenticate(email, password);
        return tokens.issue(user);
    }
}
